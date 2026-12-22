import { memo, useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { Flag } from 'lucide-react';
import type { Card, CodexEntry } from './types';
import { CODEX_TYPES, cardTags, wordCount } from './types';
import { cardText, findMentions } from './mentions';
import { iconFor } from './icons';
import { GlassCard } from './components/liquid-glass/glass-card';
import { SPRINGS, stepSpring, type Spring } from './components/liquid-glass/engine';
import { useStore } from './store';

export interface CardNodeData extends Record<string, unknown> {
  card: Card;
  codex: CodexEntry[];
  dimmed: boolean;
  /** Recién creada por el composer: animación de entrada (deal / muelles). */
  fresh?: boolean;
  dx?: number;
  dy?: number;
}

const MAX_TAGS = 3;
/* Las tarjetas no responden al puntero (ni inclinación de luz ni brillo de pulsación):
   con 20-60 tarjetas, redibujarlas en cada pointermove satura el hilo principal. */
const CARD_GLASS_OPTICS = { pointerLight: false };

/* Bordes invisibles de conexión (prototipo): no hay puntos, solo el borde
   de la tarjeta. Son handles `source` en los 4 lados; con ConnectionMode.Loose
   la dirección de la conexión la determina desde dónde arrastras. */
function EdgeHandles() {
  return (
    <>
      <Handle id="t" type="source" position={Position.Top} />
      <Handle id="r" type="source" position={Position.Right} />
      <Handle id="b" type="source" position={Position.Bottom} />
      <Handle id="l" type="source" position={Position.Left} />
    </>
  );
}

function CardNodeComponent({ id, data, selected }: NodeProps) {
  const mode = useStore((s) => s.mode);
  const updateNodeInternals = useUpdateNodeInternals();
  const { card, codex, dimmed, fresh, dx = 0, dy = 0 } = data as unknown as CardNodeData;
  const hostRef = useRef<HTMLDivElement>(null);
  const wasFreshRef = useRef(fresh);

  /* Spawn en glass: muelles del kit sobre translate/scale/opacidad del host.
     El efecto sólo arranca al montar (la tarjeta nace con `fresh`) y se
     detiene solo cuando los muelles asientan; no toca el transform de xyflow.
     Mientras dura, React Flow mide los handles con la transformación aplicada
     (bounds desplazados/escalados): al asentar re-medimos para que las aristas
     nuevas salgan y entren por donde se ve la tarjeta. */
  useLayoutEffect(() => {
    if (!fresh) return;
    const el = hostRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (mode !== 'glass') {
      // Rendimiento: la animación CSS `sg-deal` mueve y escala `.card-node`
      // (que contiene los handles). Al terminar, re-medimos igualmente.
      const onEnd = (event: AnimationEvent) => {
        if (event.target === el && event.animationName === 'sg-deal') {
          updateNodeInternals(id);
        }
      };
      el.addEventListener('animationend', onEnd);
      return () => el.removeEventListener('animationend', onEnd);
    }
    const pos: Spring = { x: 0, v: 0 };
    const size: Spring = { x: 0, v: 0 };
    const fade: Spring = { x: 0, v: 0 };
    const paint = () => {
      el.style.translate = `${dx * (1 - pos.x)}px ${dy * (1 - pos.x)}px`;
      el.style.scale = `${0.45 + 0.55 * size.x}`;
      el.style.opacity = `${Math.min(1, Math.max(0, fade.x))}`;
    };
    paint();
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
      last = now;
      // Los tres muelles avanzan cada frame (no encadenar con ||: cortocircuitaría).
      const a = stepSpring(pos, 1, SPRINGS.slide, dt);
      const b = stepSpring(size, 1, SPRINGS.press, dt);
      const c = stepSpring(fade, 1, SPRINGS.budIn, dt);
      const moving = a || b || c;
      paint();
      if (moving) raf = requestAnimationFrame(frame);
      else {
        el.style.translate = '';
        el.style.scale = '';
        el.style.opacity = '';
        updateNodeInternals(id);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      el.style.translate = '';
      el.style.scale = '';
      el.style.opacity = '';
    };
    // Sólo al montar o cambiar de modo; `fresh` se limpia a los 1,5 s y no debe cortar el muelle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  /* Red de seguridad: si la animación no llegó a emitir su fin (o se canceló
     al cambiar de modo), al limpiarse `fresh` volvemos a medir los handles una
     vez. No se ejecuta para las tarjetas que ya nacen sin `fresh`. */
  useEffect(() => {
    if (wasFreshRef.current && !fresh) updateNodeInternals(id);
    wasFreshRef.current = fresh;
  }, [fresh, id, updateNodeInternals]);

  if (card.type === 'start') {
    return (
      <div className="card-node card-start">
        <Flag size={16} />
        <span>Start</span>
        <EdgeHandles />
      </div>
    );
  }
  const tags = cardTags(card.tags);
  const words = wordCount(card.content);
  const mentionIds = findMentions(cardText(card), codex);
  const mentioned = codex.filter((e) => mentionIds.includes(e.id));
  const Icon = iconFor(card.icon);
  const badgeType = mentioned[0];
  const badgeLabel = badgeType
    ? CODEX_TYPES.find((t) => t.key === badgeType.type)?.label ?? badgeType.type
    : null;

  const content = (
    <>
      <div className="card-body">
        {badgeLabel && (
          <span className={`card-type type-${badgeType.type}`}>{badgeLabel}</span>
        )}
        <div className="card-head">
          {Icon && (
            <span className="card-icon">
              <Icon size={13} />
            </span>
          )}
          <p className="card-title">{card.title.trim() || 'Nueva tarjeta'}</p>
        </div>
        {card.summary && <p className="card-summary">{card.summary}</p>}
        {tags.length > 0 && (
          <div className="card-tags">
            {tags.slice(0, MAX_TAGS).map((t) => (
              <span key={t} className="card-tag">{t}</span>
            ))}
            {tags.length > MAX_TAGS && (
              <span className="card-tag more">+{tags.length - MAX_TAGS}</span>
            )}
          </div>
        )}
        <div className="card-meta">
          {words > 0 && <span className="card-words">{words} palabras</span>}
          {mentioned.map((m) => {
            const MentionIcon = iconFor(m.icon);
            return MentionIcon ? (
              <span key={m.id} className="mention-dot mention-icon" style={{ color: m.color }} title={m.name}>
                <MentionIcon size={12} />
              </span>
            ) : (
              <span key={m.id} className="mention-dot" style={{ background: m.color }} title={m.name} />
            );
          })}
        </div>
      </div>
      <EdgeHandles />
    </>
  );

  if (mode === 'glass') {
    return (
      <div ref={hostRef} className="card-spawn">
        <GlassCard
          material="clear"
          live={false}
          optics={CARD_GLASS_OPTICS}
          className={`card-node card-glass rounded-[14px]${dimmed ? ' dimmed' : ''}`}
          style={{ ['--card-color' as string]: card.color } as CSSProperties}
        >
          <span className="card-glow" aria-hidden="true" />
          {selected && <span className="card-ring" aria-hidden="true" />}
          {content}
        </GlassCard>
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={`card-node${selected ? ' selected' : ''}${dimmed ? ' dimmed' : ''}${fresh ? ' fresh' : ''}`}
      style={{ ['--card-color' as string]: card.color, ['--dx' as string]: `${dx}px`, ['--dy' as string]: `${dy}px` }}
      onPointerMove={(e) => {
        const el = e.currentTarget;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${e.clientX - r.left}px`);
        el.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}
    >
      <div className="card-shine" />
      {content}
    </div>
  );
}

const CardNode = memo(CardNodeComponent);
export default CardNode;
