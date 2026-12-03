import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, X } from 'lucide-react';
import clsx from 'clsx';

export const cx = clsx;

// ---------- Buttons ----------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
type Size = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const variants: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-gold-soft to-gold text-[#1b1305] font-semibold shadow-[0_1px_0_rgba(255,255,255,0.35)_inset,0_8px_24px_-8px_rgba(233,180,76,0.6)] hover:brightness-110 active:brightness-95',
  secondary: 'bg-surface-3 text-ink border border-line-strong hover:bg-[#262c3a] hover:border-white/20',
  ghost: 'text-muted hover:text-ink hover:bg-white/5',
  danger: 'bg-bad/15 text-bad border border-bad/30 hover:bg-bad/25',
  subtle: 'bg-white/5 text-ink hover:bg-white/10',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-xl',
  icon: 'h-10 w-10 rounded-xl justify-center',
  'icon-sm': 'h-8 w-8 rounded-lg justify-center',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        // A caller that passes `hidden` (e.g. "hidden sm:inline-flex") sets the display itself;
        // otherwise our inline-flex would win and the button would show on phones.
        !/(^|\s)hidden(\s|$)/.test(className ?? '') && 'inline-flex',
        'shrink-0 select-none items-center whitespace-nowrap transition duration-150 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
});

// ---------- Inputs ----------

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx('field', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  // Only use the default height when the caller didn't pick one (two min-h classes would fight).
  return <textarea ref={ref} className={cx('field resize-y leading-relaxed', !/(^|\s)min-h-/.test(className ?? '') && 'min-h-[80px]', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx('field cursor-pointer appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-8', className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239099a8' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
      {...rest}>
      {children}
    </select>
  );
});

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, size = 'md' }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; size?: 'sm' | 'md' }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex cursor-pointer items-center gap-2.5 text-left text-sm text-ink touch:min-h-10">
      <span className={cx('relative inline-flex shrink-0 rounded-full transition', size === 'sm' ? 'h-5 w-9' : 'h-6 w-11', checked ? 'bg-gold' : 'bg-surface-3 border border-line-strong')}>
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 600, damping: 35 }}
          className={cx('absolute top-0.5 rounded-full bg-white shadow', size === 'sm' ? 'h-4 w-4' : 'h-5 w-5', checked ? (size === 'sm' ? 'left-[18px]' : 'left-[22px]') : 'left-0.5')}
        />
      </span>
      {label}
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx('relative cursor-pointer rounded-lg font-medium transition', size === 'sm' ? 'px-2.5 py-1 text-xs touch:py-2' : 'px-3.5 py-1.5 text-sm touch:py-2', value === o.value ? 'text-ink' : 'text-muted hover:text-ink')}
        >
          {value === o.value && <motion.span layoutId={`seg-${options.map((x) => x.value).join()}`} className="absolute inset-0 rounded-lg bg-surface-3 shadow-sm ring-1 ring-line-strong" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- Status / badges ----------

export type Tone = 'ok' | 'info' | 'warn' | 'bad' | 'idle' | 'gold' | 'arcane';

const TONE_WORDS: Record<string, Tone> = {
  completed: 'ok', friendly: 'ok', visited: 'ok', yes: 'ok', alive: 'ok', resolved: 'ok', held: 'ok', active: 'info',
  developing: 'info', neutral: 'warn', open: 'warn', bloodied: 'warn', absent: 'warn', missing: 'warn', sold: 'idle', spent: 'idle',
  hostile: 'bad', failed: 'bad', down: 'bad', dead: 'bad', lost: 'bad', 'not started': 'idle', unknown: 'idle', abandoned: 'idle',
  dropped: 'idle', no: 'idle', retired: 'idle', 'given away': 'idle', main: 'gold', side: 'arcane', personal: 'info', faction: 'warn',
};
export const toneFor = (v: unknown): Tone => TONE_WORDS[String(v ?? '').toLowerCase()] ?? 'idle';

const toneCls: Record<Tone, string> = {
  ok: 'bg-ok/12 text-ok ring-ok/25',
  info: 'bg-info/12 text-info ring-info/25',
  warn: 'bg-warn/12 text-warn ring-warn/25',
  bad: 'bg-bad/12 text-bad ring-bad/25',
  idle: 'bg-idle/10 text-idle ring-idle/20',
  gold: 'bg-gold/12 text-gold ring-gold/25',
  arcane: 'bg-arcane/12 text-arcane ring-arcane/25',
};
export const toneText: Record<Tone, string> = {
  ok: 'text-ok', info: 'text-info', warn: 'text-warn', bad: 'text-bad', idle: 'text-idle', gold: 'text-gold', arcane: 'text-arcane',
};
export const toneBg: Record<Tone, string> = {
  ok: 'bg-ok', info: 'bg-info', warn: 'bg-warn', bad: 'bg-bad', idle: 'bg-idle', gold: 'bg-gold', arcane: 'bg-arcane',
};

export function Badge({ children, tone, className, dot }: { children: ReactNode; tone?: Tone; className?: string; dot?: boolean }) {
  const t = tone ?? toneFor(children);
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', toneCls[t], className)}>
      {dot && <span className={cx('h-1.5 w-1.5 rounded-full', toneBg[t])} />}
      {children}
    </span>
  );
}

// ---------- HP bar ----------

export function HpBar({ hp, max, temp = 0, className, showText = true, size = 'md' }: { hp: number; max: number; temp?: number; className?: string; showText?: boolean; size?: 'sm' | 'md' }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
  const tempPct = max > 0 ? Math.min(1 - pct, temp / max) : 0;
  const color = hp <= 0 ? 'bg-bad' : pct <= 0.5 ? 'bg-warn' : 'bg-ok';
  return (
    <div className={cx('w-full', className)}>
      <div className={cx('relative w-full overflow-hidden rounded-full bg-white/[0.06]', size === 'sm' ? 'h-1.5' : 'h-2.5')}>
        <motion.div className={cx('absolute inset-y-0 left-0 rounded-full', color)} initial={false} animate={{ width: `${pct * 100}%` }} transition={{ type: 'spring', stiffness: 200, damping: 30 }} />
        {tempPct > 0 && <motion.div className="absolute inset-y-0 rounded-full bg-info/80" initial={false} animate={{ left: `${pct * 100}%`, width: `${tempPct * 100}%` }} />}
      </div>
      {showText && (
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
          <span>
            <span className="font-semibold text-ink">{hp}</span> / {max} HP
          </span>
          {temp > 0 && <span className="text-info">+{temp} temp</span>}
        </div>
      )}
    </div>
  );
}

export function ProgressBar({ value, tone = 'gold', className }: { value: number; tone?: Tone; className?: string }) {
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-white/[0.06]', className)}>
      <motion.div className={cx('h-full rounded-full', toneBg[tone])} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
    </div>
  );
}

// ---------- Token / avatar ----------

export function Token({ color = '#e9b44c', icon, name, size = 40, ring, portrait }: { color?: string; icon?: string; name?: string; size?: number; ring?: boolean; portrait?: string | null }) {
  const initials = (name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div
      className={cx('relative grid shrink-0 place-items-center overflow-hidden rounded-full font-bold text-white', ring && 'ring-2 ring-gold ring-offset-2 ring-offset-bg')}
      style={{
        width: size, height: size, fontSize: size * (icon ? 0.46 : 0.36),
        background: `radial-gradient(circle at 30% 25%, ${color}ee, ${color}88 60%, ${color}55)`,
        boxShadow: `0 0 0 ${portrait ? Math.max(2, size * 0.05) : 1}px ${color}${portrait ? '' : '66'} inset, 0 6px 16px -6px ${color}88`,
      }}
    >
      {portrait ? (
        <img src={`/api/images/${portrait}`} alt={name ? `${name}'s portrait` : ''} className="absolute inset-0 h-full w-full rounded-full object-cover" style={{ padding: Math.max(2, size * 0.05) }} loading="lazy" draggable={false} />
      ) : (
        icon || initials
      )}
    </div>
  );
}

export function Avatar({ name, size = 32, online }: { name: string; size?: number; online?: boolean }) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const hue = Math.abs(hash) % 360;
  return (
    <div className="relative shrink-0">
      <div className="grid place-items-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: `linear-gradient(135deg, hsl(${hue} 55% 45%), hsl(${(hue + 40) % 360} 55% 30%))` }}>
        {name.slice(0, 1).toUpperCase()}
      </div>
      {online !== undefined && <span className={cx('absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-surface', online ? 'bg-ok' : 'bg-faint')} />}
    </div>
  );
}

// ---------- Overlays ----------

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', fn);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', fn);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
}

export function Modal({ open, onClose, title, children, width = 'max-w-lg', footer }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; width?: string; footer?: ReactNode }) {
  useEscape(open, onClose);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            className={cx('relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line-strong bg-surface shadow-2xl sm:rounded-3xl', width)}
            initial={{ opacity: 0, y: 30, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            {title && (
              <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
                <h2 className="text-lg font-semibold">{title}</h2>
                <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></Button>
              </div>
            )}
            <div className="overflow-y-auto px-5 py-5">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t border-line bg-surface-2/50 px-5 py-3">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, children, footer, width = 'sm:max-w-xl' }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEscape(open, onClose);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
          <motion.aside
            role="dialog"
            aria-modal="true"
            className={cx('absolute inset-y-0 right-0 flex w-full flex-col border-l border-line-strong bg-surface shadow-2xl', width)}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
          >
            <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
              <h2 className="min-w-0 truncate text-lg font-semibold">{title}</h2>
              <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></Button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
            {footer && <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-2/50 px-5 py-3">{footer}</div>}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Imperative confirm dialog. */
let confirmImpl: ((o: ConfirmOptions) => Promise<boolean>) | null = null;
interface ConfirmOptions { title: string; body?: ReactNode; confirmLabel?: string; danger?: boolean }
export const confirmDialog = (o: ConfirmOptions) => (confirmImpl ? confirmImpl(o) : Promise.resolve(window.confirm(o.title)));

export function ConfirmHost() {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  useEffect(() => {
    confirmImpl = (o) => new Promise((resolve) => setState({ ...o, resolve }));
    return () => void (confirmImpl = null);
  }, []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <Modal open={!!state} onClose={() => close(false)} width="max-w-sm">
      {state && (
        <div>
          <h3 className="text-lg font-semibold">{state.title}</h3>
          {state.body && <div className="mt-2 text-sm text-muted">{state.body}</div>}
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
            <Button variant={state.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>{state.confirmLabel ?? 'Confirm'}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------- Misc ----------

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-gold', className)} />;
}

export function PageLoader() {
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong px-6 py-14 text-center">
      {icon && <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gold/10 text-gold">{icon}</div>}
      <h3 className="text-base font-semibold">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SectionTitle({ icon, children, action, className }: { icon?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-3 flex items-center justify-between gap-3', className)}>
      <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
        {icon && <span className="text-gold">{icon}</span>}
        {children}
      </h3>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="heading flex items-center gap-3 text-2xl font-bold sm:text-3xl">
          {icon && <span className="text-gold">{icon}</span>}
          <span className="gold-text">{title}</span>
        </h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line-strong bg-surface-3 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted">{children}</kbd>;
}

export function NumberStepper({ value, onChange, min = -Infinity, max = Infinity, className }: { value: number; onChange: (v: number) => void; min?: number; max?: number; className?: string }) {
  return (
    <div className={cx('inline-flex items-center rounded-xl border border-line bg-surface-2', className)}>
      <button type="button" className="h-9 w-8 cursor-pointer text-muted hover:text-ink" onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <span className="w-8 text-center text-sm font-semibold tabular-nums">{value}</span>
      <button type="button" className="h-9 w-8 cursor-pointer text-muted hover:text-ink" onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  );
}
