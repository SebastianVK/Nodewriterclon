import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  getSmoothStepPath,
  useInternalNode,
  useReactFlow,
  type ConnectionLineComponentProps,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import { useStore } from './store';
import type { Card } from './types';

/* Dibujo de aristas del tablero.
   Dos ejes independientes:
   - Anclaje: `anchored` sale/entra por los handles guardados; `floating` calcula
     los puntos en el borde que mira al otro nodo (rect/cápsula Start).
   - Trazado: `curved` usa bezier (anclado) o la curva Q con deriva del 12 %
     (flotante); `orthogonal` usa getSmoothStepPath con esquinas redondeadas y
     codo ajustable (Connection.elbow). Si el destino queda detrás del lado de
     salida en anclado, la arista cae a curvo. */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CARD_FALLBACK = { w: 220, h: 120 };
const START_FALLBACK = { w: 96, h: 40 };
const SMOOTH_OFFSET = 20;
const SMOOTH_RADIUS = 8;

function isStart(node: InternalNode): boolean {
  return (node.data as { card?: Card } | undefined)?.card?.type === 'start';
}

function boxOf(node: InternalNode): Box {
  const start = isStart(node);
  const fallback = start ? START_FALLBACK : CARD_FALLBACK;
  const { x, y } = node.internals.positionAbsolute;
  return {
    x,
    y,
    w: node.measured.width ?? node.width ?? fallback.w,
    h: node.measured.height ?? node.height ?? fallback.h,
  };
}

function centerOf(b: Box): { x: number; y: number } {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/* Intersección del rayo centro→destino con el rectángulo del bounding box. */
function rectAnchor(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tx: number,
  ty: number,
): { x: number; y: number } {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = Math.min(
    dx ? halfW / Math.abs(dx) : Infinity,
    dy ? halfH / Math.abs(dy) : Infinity,
  );
  return { x: cx + dx * s, y: cy + dy * s };
}

/* Intersección del rayo centro→destino con una cápsula real:
   segmento horizontal de media longitud a = w/2 - r, radio r = h/2. */
function capsuleAnchor(
  cx: number,
  cy: number,
  w: number,
  h: number,
  tx: number,
  ty: number,
): { x: number; y: number } {
  const dx = tx - cx;
  const dy = ty - cy;
  const len = Math.hypot(dx, dy);
  if (!len) return { x: cx, y: cy };
  const ux = dx / len;
  const uy = dy / len;
  const r = h / 2;
  const a = Math.max(0, w / 2 - r);

  let t: number;
  if (Math.abs(ux) * r <= Math.abs(uy) * a) {
    // Zona vertical: el rayo corta el semicírculo superior/inferior.
    t = Math.abs(uy) > 0 ? r / Math.abs(uy) : r;
  } else {
    // Zona lateral: corta el semicírculo del extremo.
    const q = r * r - a * a * uy * uy;
    t = a * Math.abs(ux) + Math.sqrt(Math.max(0, q));
  }
  return { x: cx + ux * t, y: cy + uy * t };
}

function anchorOf(
  node: InternalNode,
  tx: number,
  ty: number,
): { x: number; y: number } {
  const b = boxOf(node);
  const c = centerOf(b);
  if (isStart(node)) return capsuleAnchor(c.x, c.y, b.w, b.h, tx, ty);
  return rectAnchor(c.x, c.y, b.w / 2, b.h / 2, tx, ty);
}

/* Curva Q del estilo flotante con deriva perpendicular del 12 %. */
function threadPath(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
): string {
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const nx = -(p2.y - p1.y) * 0.12;
  const ny = (p2.x - p1.x) * 0.12;
  return `M ${p1.x} ${p1.y} Q ${mx + nx} ${my + ny} ${p2.x} ${p2.y}`;
}

function oppositeOf(position: Position): Position {
  switch (position) {
    case Position.Top:
      return Position.Bottom;
    case Position.Bottom:
      return Position.Top;
    case Position.Left:
      return Position.Right;
    case Position.Right:
      return Position.Left;
  }
}

/* Punto medio del lado de un nodo (los grupos y tarjetas usan su caja;
   la cápsula Start tiene ahí su borde real). */
function sideAnchorOf(node: InternalNode, side: Position): { x: number; y: number } {
  const b = boxOf(node);
  const c = centerOf(b);
  switch (side) {
    case Position.Top:
      return { x: c.x, y: b.y };
    case Position.Right:
      return { x: b.x + b.w, y: c.y };
    case Position.Bottom:
      return { x: c.x, y: b.y + b.h };
    case Position.Left:
    default:
      return { x: b.x, y: c.y };
  }
}

/* Lados enfrentados según el eje dominante entre dos centros. */
function facingSides(
  from: { x: number; y: number },
  to: { x: number; y: number },
): { source: Position; target: Position } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const source = dx >= 0 ? Position.Right : Position.Left;
    return { source, target: oppositeOf(source) };
  }
  const source = dy >= 0 ? Position.Bottom : Position.Top;
  return { source, target: oppositeOf(source) };
}

function isOppositeSides(a: Position, b: Position): boolean {
  return oppositeOf(a) === b;
}

/* Eje en el que se mueve el codo: con handles horizontales (L/R) el segmento
   libre es vertical y se desplaza en X (centerX); con T/B se desplaza en Y. */
function smoothAxisOf(position: Position): 'x' | 'y' {
  return position === Position.Left || position === Position.Right ? 'x' : 'y';
}

/* true si el destino queda detrás del lado de salida (sólo anclado). */
function isBehindSourceSide(
  sourcePosition: Position,
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
): boolean {
  switch (sourcePosition) {
    case Position.Right:
      return targetX <= sourceX;
    case Position.Left:
      return targetX >= sourceX;
    case Position.Bottom:
      return targetY <= sourceY;
    case Position.Top:
      return targetY >= sourceY;
  }
}

interface SmoothInput {
  sourceX: number;
  sourceY: number;
  sourcePosition: Position;
  targetX: number;
  targetY: number;
  targetPosition: Position;
  elbow: number;
}

interface SmoothResult {
  path: string;
  labelX: number;
  labelY: number;
  axis: 'x' | 'y';
  opposite: boolean;
  defaultCenter: number;
}

/* Trazado recto con getSmoothStepPath. En puertos opuestos admite codo
   (centerX/centerY) y reduce el hueco de salida cuando las tarjetas están
   casi pegadas para no dibujar un escalón hacia atrás. */
function smoothGeometry(input: SmoothInput): SmoothResult {
  const { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, elbow } = input;
  const axis = smoothAxisOf(sourcePosition);
  const opposite = isOppositeSides(sourcePosition, targetPosition);
  const defaultCenter = axis === 'x' ? (sourceX + targetX) / 2 : (sourceY + targetY) / 2;
  let offset = SMOOTH_OFFSET;
  let centerProps: { centerX?: number; centerY?: number } = {};
  if (opposite) {
    const gap = axis === 'x' ? Math.abs(targetX - sourceX) : Math.abs(targetY - sourceY);
    offset = Math.min(SMOOTH_OFFSET, Math.max(0, gap / 2));
    const center = defaultCenter + elbow;
    centerProps = axis === 'x' ? { centerX: center } : { centerY: center };
  }
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    offset,
    borderRadius: SMOOTH_RADIUS,
    ...centerProps,
  });
  return { path, labelX, labelY, axis, opposite, defaultCenter };
}

interface ThreadEdgeData extends Record<string, unknown> {
  elbow?: number;
  summary?: boolean;
}

function edgeData(props: EdgeProps): { elbow: number; summary: boolean } {
  const data = (props.data ?? {}) as ThreadEdgeData;
  return {
    elbow: typeof data.elbow === 'number' && Number.isFinite(data.elbow) ? data.elbow : 0,
    summary: data.summary === true,
  };
}

/* Desfase estable por arista para que los pulsos no vayan todos en sincronía. */
function pulseDelay(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return (hash % 36) / 10;
}

interface EdgePathProps {
  edge: EdgeProps;
  path: string;
}

/* Línea base + pulso neón en glass. En Rendimiento no se monta el pulso ni se
   toca el CSS heredado (el discontinuo animado sigue igual que en main). */
function EdgePath({ edge, path }: EdgePathProps) {
  const glass = useStore((s) => s.mode === 'glass');
  const { summary } = edgeData(edge);
  const pulse = glass && !summary;

  return (
    <>
      <BaseEdge
        id={edge.id}
        path={path}
        label={edge.label}
        labelStyle={edge.labelStyle}
        labelShowBg={edge.labelShowBg}
        labelBgStyle={edge.labelBgStyle}
        labelBgPadding={edge.labelBgPadding}
        labelBgBorderRadius={edge.labelBgBorderRadius}
        markerEnd={edge.markerEnd}
        markerStart={edge.markerStart}
        style={edge.style}
        interactionWidth={edge.interactionWidth}
      />
      {pulse && (
        <path
          className="sg-edge-pulse"
          d={path}
          pathLength={100}
          fill="none"
          aria-hidden="true"
          style={{ '--sg-edge-delay': `${pulseDelay(edge.id)}s` } as CSSProperties}
        />
      )}
    </>
  );
}

function CurvedEdge(props: EdgeProps) {
  const [path] = getBezierPath({
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
    curvature: props.pathOptions?.curvature,
  });
  return <EdgePath edge={props} path={path} />;
}

function belongsToOwnHandle(target: EventTarget | null, edgeId: string): boolean {
  if (!(target instanceof Element)) return false;
  const handle = target.closest('.edge-elbow-handle');
  return handle instanceof HTMLElement && handle.dataset.elbowEdge === edgeId;
}

function belongsToOwnEdge(target: EventTarget | null, edgeId: string): boolean {
  if (!(target instanceof Element)) return false;
  const edge = target.closest('.react-flow__edge');
  return edge instanceof Element && edge.getAttribute('data-id') === edgeId;
}

interface OrthogonalEdgeProps {
  edge: EdgeProps;
  sourceX: number;
  sourceY: number;
  sourcePosition: Position;
  targetX: number;
  targetY: number;
  targetPosition: Position;
  storedElbow: number;
  summary: boolean;
}

function OrthogonalEdge({
  edge,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  storedElbow,
  summary,
}: OrthogonalEdgeProps) {
  const updateElbow = useStore((s) => s.setConnectionElbow);
  const { screenToFlowPosition } = useReactFlow();
  const [dragElbow, setDragElbow] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const dragRef = useRef<{ pointerId: number; value: number } | null>(null);

  // Tras soltar, el valor local se mantiene hasta que el store llega al Edge
  // (evita un parpadeo al valor viejo mientras syncEdges actualiza las aristas).
  useEffect(() => {
    if (!dragging && dragElbow !== null && dragElbow === storedElbow) {
      setDragElbow(null);
    }
  }, [dragging, dragElbow, storedElbow]);

  const elbow = dragElbow ?? storedElbow;
  const geo = smoothGeometry({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    elbow,
  });
  const canElbow = geo.opposite && !summary && edge.source !== edge.target;
  const visible = hovered || dragging || edge.selected === true;

  function startDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, value: storedElbow };
    setDragging(true);
    setHovered(true);
  }

  function moveDrag(e: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const point = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const raw = geo.axis === 'x' ? point.x - geo.defaultCenter : point.y - geo.defaultCenter;
    const next = Math.round(raw);
    drag.value = next;
    setDragElbow(next);
  }

  function endDrag(e: ReactPointerEvent<HTMLButtonElement>, commit: boolean) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    if (commit) {
      if (drag.value !== storedElbow) updateElbow(edge.id, drag.value);
      else setDragElbow(null);
    } else {
      setDragElbow(null);
    }
  }

  return (
    <>
      <g
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={(e) => {
          if (dragging) return;
          if (belongsToOwnHandle(e.relatedTarget, edge.id)) return;
          setHovered(false);
        }}
      >
        <EdgePath edge={edge} path={geo.path} />
      </g>
      {canElbow && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`edge-elbow-handle nodrag nopan${visible ? ' visible' : ''}${dragging ? ' dragging' : ''}`}
            data-elbow-edge={edge.id}
            data-axis={geo.axis}
            // La posición y la escala se componen en CSS con variables: la
            // propiedad `scale` suelta iría por fuera del `transform` y
            // desplazaría el handle al hacer hover (escala el translate).
            style={
              {
                '--elbow-x': `${geo.labelX}px`,
                '--elbow-y': `${geo.labelY}px`,
                cursor: geo.axis === 'x' ? 'ew-resize' : 'ns-resize',
              } as CSSProperties
            }
            aria-label="Ajustar codo de la conexión"
            title="Arrastra para ajustar el codo"
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={(e) => {
              if (dragging) return;
              if (belongsToOwnEdge(e.relatedTarget, edge.id)) return;
              setHovered(false);
            }}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={(e) => endDrag(e, true)}
            onPointerCancel={(e) => endDrag(e, false)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          />
        </EdgeLabelRenderer>
      )}
    </>
  );
}

function FloatingCurvedEdge(props: EdgeProps) {
  const sourceNode = useInternalNode(props.source);
  const targetNode = useInternalNode(props.target);

  if (!sourceNode || !targetNode) return <CurvedEdge {...props} />;

  const sc = centerOf(boxOf(sourceNode));
  const tc = centerOf(boxOf(targetNode));
  const p1 = anchorOf(sourceNode, tc.x, tc.y);
  const p2 = anchorOf(targetNode, sc.x, sc.y);

  return <EdgePath edge={props} path={threadPath(p1, p2)} />;
}

function FloatingOrthogonalEdge(props: EdgeProps) {
  const sourceNode = useInternalNode(props.source);
  const targetNode = useInternalNode(props.target);

  if (!sourceNode || !targetNode) return <CurvedEdge {...props} />;

  const sc = centerOf(boxOf(sourceNode));
  const tc = centerOf(boxOf(targetNode));
  const sides = facingSides(sc, tc);
  const p1 = sideAnchorOf(sourceNode, sides.source);
  const p2 = sideAnchorOf(targetNode, sides.target);
  // Cajas solapadas o casi alineadas: el ancla del lado dominante puede quedar
  // detrás del lado de salida; igual que en anclado, se cae al trazado curvo.
  if (isBehindSourceSide(sides.source, p1.x, p1.y, p2.x, p2.y)) {
    return <FloatingCurvedEdge {...props} />;
  }
  const { elbow, summary } = edgeData(props);

  return (
    <OrthogonalEdge
      edge={props}
      sourceX={p1.x}
      sourceY={p1.y}
      sourcePosition={sides.source}
      targetX={p2.x}
      targetY={p2.y}
      targetPosition={sides.target}
      storedElbow={elbow}
      summary={summary}
    />
  );
}

function AnchoredOrthogonalEdge(props: EdgeProps) {
  if (
    isBehindSourceSide(
      props.sourcePosition,
      props.sourceX,
      props.sourceY,
      props.targetX,
      props.targetY,
    )
  ) {
    return <CurvedEdge {...props} />;
  }
  const { elbow, summary } = edgeData(props);

  return (
    <OrthogonalEdge
      edge={props}
      sourceX={props.sourceX}
      sourceY={props.sourceY}
      sourcePosition={props.sourcePosition}
      targetX={props.targetX}
      targetY={props.targetY}
      targetPosition={props.targetPosition}
      storedElbow={elbow}
      summary={summary}
    />
  );
}

export function PrototypeConnectionLine({
  fromNode,
  fromX,
  fromY,
  fromPosition,
  toNode,
  toX,
  toY,
  toPosition,
}: ConnectionLineComponentProps) {
  // `toX`/`toY` vienen en coordenadas del lienzo (como las aristas); `pointer`
  // viene en coordenadas de pantalla y provocaba que la punta se alejara del cursor.
  const linkAnchor = useStore((s) => s.linkAnchor);
  const linkRoute = useStore((s) => s.linkRoute);
  const renderPath = (d: string) => (
    <path className="react-flow__connection-path" d={d} fill="none" />
  );

  if (linkRoute === 'orthogonal') {
    if (linkAnchor === 'floating' && fromNode) {
      const sc = centerOf(boxOf(fromNode));
      if (toNode) {
        const tc = centerOf(boxOf(toNode));
        const sides = facingSides(sc, tc);
        const p1 = sideAnchorOf(fromNode, sides.source);
        const p2 = sideAnchorOf(toNode, sides.target);
        if (!isBehindSourceSide(sides.source, p1.x, p1.y, p2.x, p2.y)) {
          const geo = smoothGeometry({
            sourceX: p1.x,
            sourceY: p1.y,
            sourcePosition: sides.source,
            targetX: p2.x,
            targetY: p2.y,
            targetPosition: sides.target,
            elbow: 0,
          });
          return renderPath(geo.path);
        }
        // Cajas solapadas: mismo fallback curvo que la arista final.
        const start = anchorOf(fromNode, toX, toY);
        return renderPath(threadPath(start, { x: toX, y: toY }));
      }
      const sides = facingSides(sc, { x: toX, y: toY });
      const p1 = sideAnchorOf(fromNode, sides.source);
      if (!isBehindSourceSide(sides.source, p1.x, p1.y, toX, toY)) {
        const geo = smoothGeometry({
          sourceX: p1.x,
          sourceY: p1.y,
          sourcePosition: sides.source,
          targetX: toX,
          targetY: toY,
          targetPosition: sides.target,
          elbow: 0,
        });
        return renderPath(geo.path);
      }
    }
    const sourcePosition = fromPosition ?? Position.Right;
    const targetPosition = toPosition ?? oppositeOf(sourcePosition);
    if (
      linkAnchor === 'anchored' &&
      !isBehindSourceSide(sourcePosition, fromX, fromY, toX, toY)
    ) {
      const geo = smoothGeometry({
        sourceX: fromX,
        sourceY: fromY,
        sourcePosition,
        targetX: toX,
        targetY: toY,
        targetPosition,
        elbow: 0,
      });
      return renderPath(geo.path);
    }
    // Anclado hacia atrás (o sin nodo de origen en flotante): cae a curvo.
  }

  if (linkAnchor === 'floating' && fromNode) {
    const end = { x: toX, y: toY };
    const start = anchorOf(fromNode, end.x, end.y);
    return renderPath(threadPath(start, end));
  }

  const [path] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    sourcePosition: fromPosition ?? Position.Right,
    targetX: toX,
    targetY: toY,
    targetPosition: toPosition ?? Position.Left,
  });
  return renderPath(path);
}

function ThreadEdge(props: EdgeProps) {
  const linkAnchor = useStore((s) => s.linkAnchor);
  const linkRoute = useStore((s) => s.linkRoute);
  if (linkRoute === 'curved') {
    return linkAnchor === 'floating' ? <FloatingCurvedEdge {...props} /> : <CurvedEdge {...props} />;
  }
  return linkAnchor === 'floating' ? (
    <FloatingOrthogonalEdge {...props} />
  ) : (
    <AnchoredOrthogonalEdge {...props} />
  );
}

export default memo(ThreadEdge);
