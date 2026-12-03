import { PortraitPicker } from '../components/Portrait';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Dices, Lightbulb, Sparkles, Wand2 } from 'lucide-react';
import {
  ABILITIES, ABILITY_NAMES, ALIGNMENTS, BACKGROUNDS, CLASSES, POINT_BUY_BUDGET, POINT_BUY_COST, SKILLS, SKILL_KEYS, SPECIES,
  STANDARD_ARRAY, fmtMod, hpForLevel, mod, profBonus, type Ability, type Skill,
} from '@shared/rules';
import { blankCharacter, TOKEN_COLORS } from '@shared/character';
import { ABILITY_PLAIN, CLASS_GUIDE, CLASS_QUIZ, COMPLEXITY_LABEL, STEP_HELP, rankClasses } from '@shared/guide';
import { uid as uidSafe } from '../lib/format';
import { roll } from '@shared/dice';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { useHomebrewRules } from '../lib/homebrew';
import { Badge, Button, Field, Input, NumberStepper, Segmented, Select, Textarea, Token, cx } from '../components/ui';
import type { Character, CharacterData } from '@shared/types';

const STEPS = ['Class', 'Species', 'Background', 'Abilities', 'Skills', 'Details'] as const;
type Method = 'standard' | 'pointbuy' | 'roll';
const ICONS = ['⚔️', '🗡️', '🏹', '🛡️', '🔥', '✨', '🌿', '📖', '🎻', '👁️', '🪓', '👊', '🐉', '🌙', '💀', '🦊', '🐺', '🦉', '⚡', '❄️'];

export default function CharacterWizard() {
  useHomebrewRules();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const campaignId = params.get('campaign');
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);

  const [className, setClassName] = useState('Fighter');
  const [species, setSpecies] = useState('Human');
  const [background, setBackground] = useState('Soldier');
  const [bonusMode, setBonusMode] = useState<'2-1' | '1-1-1'>('2-1');
  const [plus2, setPlus2] = useState<Ability>('str');
  const [plus1, setPlus1] = useState<Ability>('con');
  const [triple, setTriple] = useState<Ability[]>(['str', 'dex', 'con']);
  const [method, setMethod] = useState<Method>('standard');
  const [pool, setPool] = useState<number[]>(STANDARD_ARRAY);
  const [assign, setAssign] = useState<Record<Ability, number | null>>({ str: 0, dex: 2, con: 1, int: 5, wis: 3, cha: 4 });
  const [pointBuy, setPointBuy] = useState<Record<Ability, number>>({ str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 });
  const [classSkills, setClassSkills] = useState<Skill[]>([]);
  const [bgSkills, setBgSkills] = useState<Skill[]>([]);
  const [name, setName] = useState('');
  const [alignment, setAlignment] = useState('Neutral');
  const [level, setLevel] = useState(1);
  const [subclass, setSubclass] = useState('');
  const [color, setColor] = useState(TOKEN_COLORS[Math.floor(Math.random() * TOKEN_COLORS.length)]);
  const [icon, setIcon] = useState('⚔️');
  const [backstory, setBackstory] = useState('');
  const [appearance, setAppearance] = useState('');
  const [portrait, setPortrait] = useState('');
  const [saving, setSaving] = useState(false);

  const cls = CLASSES[className];
  const bg = BACKGROUNDS[background];
  const bgAbilities: Ability[] = bg.abilities === 'any' ? [...ABILITIES] : bg.abilities;
  const fixedBgSkills: Skill[] = bg.skills === 'any' ? bgSkills : bg.skills;

  const baseScores: Record<Ability, number> = useMemo(() => {
    if (method === 'pointbuy') return pointBuy;
    const out = {} as Record<Ability, number>;
    for (const a of ABILITIES) out[a] = assign[a] != null ? pool[assign[a]!] : 8;
    return out;
  }, [method, pointBuy, assign, pool]);

  const bonuses: Partial<Record<Ability, number>> = useMemo(() => {
    if (bonusMode === '2-1') return plus2 === plus1 ? { [plus2]: 2 } : { [plus2]: 2, [plus1]: 1 };
    const list = bg.abilities === 'any' ? triple : bgAbilities;
    return Object.fromEntries(list.map((a) => [a, 1]));
  }, [bonusMode, plus2, plus1, triple, bg, bgAbilities]);

  const finalScores = Object.fromEntries(ABILITIES.map((a) => [a, Math.min(20, baseScores[a] + (bonuses[a] ?? 0))])) as Record<Ability, number>;
  const pointsSpent = ABILITIES.reduce((s, a) => s + POINT_BUY_COST[pointBuy[a]], 0);
  const conMod = mod(finalScores.con);
  const maxHp = hpForLevel(className, level, conMod);
  const classOptions = (cls.skillOptions === 'any' ? SKILL_KEYS : cls.skillOptions).filter((s) => !fixedBgSkills.includes(s));

  function pickClass(n: string) {
    setClassName(n);
    setClassSkills([]);
    setIcon(CLASSES[n].icon);
  }
  function pickBackground(n: string) {
    setBackground(n);
    const b = BACKGROUNDS[n];
    const allowed = b.abilities === 'any' ? [...ABILITIES] : b.abilities;
    setPlus2(allowed[0]);
    setPlus1(allowed[1]);
    setTriple(allowed.slice(0, 3));
    setBgSkills([]);
    setClassSkills((s) => s.filter((x) => b.skills === 'any' || !b.skills.includes(x)));
  }
  function rollStats() {
    const vals = Array.from({ length: 6 }, () => roll('4d6kh3')!.total).sort((a, b) => b - a);
    setPool(vals);
    setAssign({ str: null, dex: null, con: null, int: null, wis: null, cha: null });
  }
  function setMethodAndReset(m: Method) {
    setMethod(m);
    if (m === 'standard') {
      setPool(STANDARD_ARRAY);
      setAssign({ str: null, dex: null, con: null, int: null, wis: null, cha: null });
    }
    if (m === 'roll') rollStats();
  }
  function autoAssign() {
    // Put the highest values in the class's most likely primary abilities.
    const priority: Record<string, Ability[]> = {
      Barbarian: ['str', 'con', 'dex', 'wis', 'cha', 'int'], Bard: ['cha', 'dex', 'con', 'wis', 'int', 'str'], Cleric: ['wis', 'con', 'str', 'cha', 'dex', 'int'],
      Druid: ['wis', 'con', 'dex', 'int', 'cha', 'str'], Fighter: ['str', 'con', 'dex', 'wis', 'cha', 'int'], Monk: ['dex', 'wis', 'con', 'str', 'int', 'cha'],
      Paladin: ['str', 'cha', 'con', 'wis', 'dex', 'int'], Ranger: ['dex', 'wis', 'con', 'str', 'int', 'cha'], Rogue: ['dex', 'con', 'int', 'wis', 'cha', 'str'],
      Sorcerer: ['cha', 'con', 'dex', 'wis', 'int', 'str'], Warlock: ['cha', 'con', 'dex', 'wis', 'int', 'str'], Wizard: ['int', 'con', 'dex', 'wis', 'cha', 'str'],
    };
    const order = priority[className] ?? [...ABILITIES];
    const idx = pool.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
    const next = {} as Record<Ability, number | null>;
    order.forEach((a, i) => (next[a] = idx[i]));
    setAssign(next);
  }

  const assignmentComplete = method === 'pointbuy' ? pointsSpent <= POINT_BUY_BUDGET : ABILITIES.every((a) => assign[a] != null);
  const canNext = [
    true,
    true,
    bg.skills !== 'any' || bgSkills.length === 2,
    assignmentComplete,
    classSkills.length === Math.min(cls.skillCount, classOptions.length),
    name.trim().length > 0,
  ][step];

  function go(n: number) {
    setDir(n > step ? 1 : -1);
    setStep(n);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function create() {
    setSaving(true);
    const sp = SPECIES[species];
    const data: CharacterData = {
      ...blankCharacter(),
      name: name.trim(), species, className, background, alignment, level, subclass: level >= 3 ? subclass || cls.subclass : '',
      abilities: finalScores, saveProfs: cls.saves, skillProfs: [...new Set([...fixedBgSkills, ...classSkills])],
      maxHp, hp: maxHp, ac: 10 + mod(finalScores.dex), speed: sp.speed, initiativeBonus: bg.feat === 'Alert' ? profBonus(level) : 0, color, icon, backstory, appearance, ...(portrait ? { portrait } : {}),
      proficiencies: `Armor: ${cls.armor}`,
      features: [
        ...sp.traits.map((t) => ({ id: uidSafe(), name: t, source: species })),
        ...(bg.feat ? [{ id: uidSafe(), name: bg.feat, source: `${background} background (feat)` }] : []),
      ],
      inventory: [{ id: uidSafe(), name: "Explorer's pack", qty: 1 }],
      coins: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    };
    try {
      const c = await api.post<Character>('/characters', { data, campaignId });
      qc.invalidateQueries({ queryKey: keys.characters });
      if (campaignId) {
        qc.invalidateQueries({ queryKey: keys.campaign(campaignId) });
        qc.invalidateQueries({ queryKey: keys.campaigns });
      }
      toast.success(`${c.data.name} is ready for adventure!`);
      navigate(campaignId ? `/c/${campaignId}` : `/characters/${c.id}`);
    } catch (e) {
      toast.error(errMsg(e));
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="heading text-3xl font-bold"><span className="gold-text">Forge a hero</span></h1>
          <p className="mt-1 text-sm text-muted">2024 rules (SRD 5.2). You can change everything later on the character sheet.</p>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5">
          <Token color={color} icon={icon} size={40} />
          <div className="text-sm">
            <div className="font-semibold">{name || 'Unnamed hero'}</div>
            <div className="text-xs text-muted">Lv {level} {species} {className} · {maxHp} HP</div>
          </div>
        </div>
      </div>

      {/* stepper */}
      <ol className="no-scrollbar mb-8 flex gap-2 overflow-x-auto">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <button
              onClick={() => i < step && go(i)}
              className={cx('w-full min-w-[90px] cursor-pointer rounded-xl border px-3 py-2 text-left text-xs transition', i === step ? 'border-gold/50 bg-gold/10' : i < step ? 'border-line bg-surface hover:border-line-strong' : 'border-line bg-surface/40 opacity-60')}
            >
              <span className={cx('flex items-center gap-1.5 font-semibold', i <= step ? 'text-gold' : 'text-muted')}>
                {i < step ? <Check className="h-3.5 w-3.5" /> : <span className="tabular-nums">{i + 1}</span>}
                {s}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <p className="mb-5 flex gap-2 rounded-xl border border-line bg-surface/60 px-4 py-3 text-sm text-muted">
        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-gold" />{STEP_HELP[step]}
      </p>

      <AnimatePresence mode="wait" custom={dir}>
        <motion.div key={step} custom={dir} initial={{ opacity: 0, x: dir * 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: dir * -30 }} transition={{ duration: 0.22 }}>
          {step === 0 && (
            <div className="space-y-4">
              <ClassQuiz onPick={pickClass} picked={className} />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Object.values(CLASSES).map((c) => {
                  const g = CLASS_GUIDE[c.name];
                  return (
                    <ChoiceCard key={c.name} active={className === c.name} onClick={() => pickClass(c.name)} icon={c.icon} title={c.name} body={g?.plain ?? c.blurb}
                      extra={g && <>Good if you like {g.goodFor}.</>}
                      meta={[...(g ? [COMPLEXITY_LABEL[g.complexity]] : []), `d${c.hitDie} hit die`, c.primary, c.caster !== 'none' ? 'Spellcaster' : 'Martial']} />
                  );
                })}
                <MakeOwn kind="class" label="Make your own class" />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.values(SPECIES).map((s) => (
                <ChoiceCard key={s.name} active={species === s.name} onClick={() => setSpecies(s.name)} icon={s.icon} title={s.name}
                  body={s.traits.length ? s.traits.join(' · ') : 'Homebrew species: add your own traits on the sheet.'} meta={[`Speed ${s.speed} ft`, s.size]} />
              ))}
              <MakeOwn kind="species" label="Make your own species" />
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {Object.values(BACKGROUNDS).map((b) => (
                  <ChoiceCard key={b.name} active={background === b.name} onClick={() => pickBackground(b.name)} title={b.name} body={b.blurb}
                    meta={b.skills === 'any' ? ['Any 2 skills'] : b.skills.map((s) => SKILLS[s].name)} />
                ))}
                <MakeOwn kind="background" label="Make your own background" />
              </div>
              <div className="card space-y-5 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">Ability score increases</h3>
                    <p className="text-sm text-muted">Your background raises {bg.abilities === 'any' ? 'any abilities' : bgAbilities.map((a) => ABILITY_NAMES[a]).join(', ')}.</p>
                  </div>
                  <Segmented size="sm" value={bonusMode} onChange={setBonusMode} options={[{ value: '2-1', label: '+2 / +1' }, { value: '1-1-1', label: '+1 / +1 / +1' }]} />
                </div>
                {bonusMode === '2-1' ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="+2 to">
                      <Select value={plus2} onChange={(e) => { const v = e.target.value as Ability; setPlus2(v); if (v === plus1) setPlus1(bgAbilities.find((a) => a !== v)!); }}>
                        {bgAbilities.map((a) => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
                      </Select>
                    </Field>
                    <Field label="+1 to">
                      <Select value={plus1} onChange={(e) => setPlus1(e.target.value as Ability)}>
                        {bgAbilities.filter((a) => a !== plus2).map((a) => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
                      </Select>
                    </Field>
                  </div>
                ) : bg.abilities === 'any' ? (
                  <div className="flex flex-wrap gap-2">
                    {ABILITIES.map((a) => (
                      <Chip key={a} active={triple.includes(a)} onClick={() => setTriple((t) => (t.includes(a) ? t.filter((x) => x !== a) : t.length < 3 ? [...t, a] : t))}>{ABILITY_NAMES[a]} +1</Chip>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">{bgAbilities.map((a) => <Badge key={a} tone="gold">{ABILITY_NAMES[a]} +1</Badge>)}</div>
                )}
                {bg.skills === 'any' && (
                  <div>
                    <h3 className="mb-2 font-semibold">Background skills <span className="text-sm font-normal text-muted">({bgSkills.length}/2)</span></h3>
                    <div className="flex flex-wrap gap-2">
                      {SKILL_KEYS.map((s) => (
                        <Chip key={s} active={bgSkills.includes(s)} onClick={() => setBgSkills((x) => (x.includes(s) ? x.filter((y) => y !== s) : x.length < 2 ? [...x, s] : x))}>{SKILLS[s].name}</Chip>
                      ))}
                    </div>
                  </div>
                )}
                {bg.feat && <p className="text-sm text-muted">Origin feat: <span className="font-medium text-ink">{bg.feat}</span></p>}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Segmented value={method} onChange={setMethodAndReset} options={[{ value: 'standard', label: 'Standard array' }, { value: 'pointbuy', label: 'Point buy' }, { value: 'roll', label: 'Roll 4d6' }]} />
                <div className="flex gap-2">
                  {method === 'roll' && <Button size="sm" onClick={rollStats}><Dices className="h-4 w-4" />Reroll</Button>}
                  {method !== 'pointbuy' && <Button size="sm" onClick={autoAssign}><Sparkles className="h-4 w-4" />Suggest for {className}</Button>}
                  {method === 'pointbuy' && (
                    <Badge tone={pointsSpent > POINT_BUY_BUDGET ? 'bad' : pointsSpent === POINT_BUY_BUDGET ? 'ok' : 'gold'} className="text-xs">
                      {POINT_BUY_BUDGET - pointsSpent} points left
                    </Badge>
                  )}
                </div>
              </div>
              {method === 'roll' && (
                <div className="flex flex-wrap gap-2">
                  {pool.map((v, i) => (
                    <motion.div key={`${i}-${v}`} initial={{ rotate: -90, scale: 0.5, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} transition={{ delay: i * 0.06, type: 'spring' }}
                      className={cx('grid h-11 w-11 place-items-center rounded-xl border text-lg font-bold tabular-nums', Object.values(assign).includes(i) ? 'border-line text-faint' : 'border-gold/40 bg-gold/10 text-gold')}>
                      {v}
                    </motion.div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ABILITIES.map((a) => {
                  const fin = finalScores[a];
                  const isSave = cls.saves.includes(a);
                  return (
                    <div key={a} className="card flex items-center gap-4 p-4">
                      <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-line-strong bg-surface-2 text-center">
                        <div>
                          <div className="text-2xl font-bold leading-none">{fmtMod(mod(fin))}</div>
                          <div className="mt-1 text-[11px] text-muted">{fin}</div>
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 font-semibold">
                          {ABILITY_NAMES[a]}
                          {isSave && <Badge tone="gold">Save</Badge>}
                        </div>
                        <p className="mt-0.5 text-xs leading-snug text-muted">{ABILITY_PLAIN[a]}</p>
                        <div className="mt-2 flex items-center gap-2">
                          {method === 'pointbuy' ? (
                            <NumberStepper value={pointBuy[a]} min={8} max={15} onChange={(v) => setPointBuy((p) => ({ ...p, [a]: v }))} />
                          ) : (
                            <Select value={assign[a] ?? ''} onChange={(e) => {
                              const v = e.target.value === '' ? null : Number(e.target.value);
                              setAssign((cur) => {
                                const next = { ...cur };
                                for (const k of ABILITIES) if (k !== a && next[k] === v && v !== null) next[k] = cur[a];
                                next[a] = v;
                                return next;
                              });
                            }} className="h-9 w-24 py-1">
                              <option value="">—</option>
                              {pool.map((v, i) => <option key={i} value={i}>{v}</option>)}
                            </Select>
                          )}
                          {bonuses[a] ? <Badge tone="ok">+{bonuses[a]}</Badge> : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="card p-5">
                <h3 className="font-semibold">From your background</h3>
                <div className="mt-3 flex flex-wrap gap-2">{fixedBgSkills.map((s) => <Badge key={s} tone="ok"><Check className="h-3 w-3" />{SKILLS[s].name}</Badge>)}</div>
              </div>
              <div className="card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">Choose {cls.skillCount} from your class <span className="text-sm font-normal text-muted">({classSkills.length}/{cls.skillCount})</span></h3>
                  <Button size="sm" variant="subtle" onClick={() => {
                    const pref = CLASS_GUIDE[className]?.skills ?? [];
                    const order = [...pref.filter((x) => classOptions.includes(x)), ...classOptions.filter((x) => !pref.includes(x))];
                    setClassSkills(order.slice(0, cls.skillCount));
                  }}><Wand2 className="h-4 w-4" />Pick good ones for me</Button>
                </div>
                <p className="mt-1 text-xs text-muted">The number is your bonus when you roll that skill. Higher is better.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {classOptions.map((s) => {
                    const bonus = mod(finalScores[SKILLS[s].ability]) + profBonus(level);
                    return (
                      <Chip key={s} active={classSkills.includes(s)} onClick={() => setClassSkills((x) => (x.includes(s) ? x.filter((y) => y !== s) : x.length < cls.skillCount ? [...x, s] : x))}>
                        {SKILLS[s].name} <span className="text-faint">{fmtMod(bonus)}</span>
                      </Chip>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="card space-y-4 p-5">
                <Field label="Character name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Brann Ironvale" /></Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label="Alignment">
                    <Select value={alignment} onChange={(e) => setAlignment(e.target.value)}>{ALIGNMENTS.map((a) => <option key={a}>{a}</option>)}</Select>
                  </Field>
                  <Field label="Starting level"><Input type="number" min={1} max={20} value={level} onChange={(e) => setLevel(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></Field>
                  {level >= 3 && <Field label="Subclass"><Input value={subclass} onChange={(e) => setSubclass(e.target.value)} placeholder={cls.subclass} /></Field>}
                </div>
                <div>
                  <span className="label">Token</span>
                  <div className="flex flex-wrap gap-2">
                    {TOKEN_COLORS.map((c) => (
                      <button key={c} onClick={() => setColor(c)} className={cx('h-8 w-8 cursor-pointer rounded-full transition', color === c && 'ring-2 ring-white ring-offset-2 ring-offset-surface')} style={{ background: c }} aria-label={`Colour ${c}`} />
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {ICONS.map((i) => (
                      <button key={i} onClick={() => setIcon(i)} className={cx('grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-lg transition', icon === i ? 'bg-gold/20 ring-1 ring-gold/50' : 'bg-surface-2 hover:bg-surface-3')}>{i}</button>
                    ))}
                  </div>
                </div>
                <Field label="Appearance"><Input value={appearance} onChange={(e) => setAppearance(e.target.value)} placeholder="Scar over one eye, silver braid…" /></Field>
                <Field label="Backstory"><Textarea value={backstory} onChange={(e) => setBackstory(e.target.value)} placeholder="Where do they come from? What do they want?" rows={4} /></Field>
              </div>
              <div className="card h-fit p-5">
                <div className="flex items-center gap-3">
                  <PortraitPicker color={color} icon={icon} name={name} portrait={portrait} size={56} editable onChange={setPortrait} />
                  <div>
                    <div className="text-lg font-semibold">{name || 'Unnamed hero'}</div>
                    <div className="text-sm text-muted">Level {level} {species} {className}</div>
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                  <Stat label="HP" value={maxHp} />
                  <Stat label="AC" value={10 + mod(finalScores.dex)} />
                  <Stat label="Speed" value={SPECIES[species].speed} />
                </div>
                <div className="mt-3 grid grid-cols-6 gap-1 text-center">
                  {ABILITIES.map((a) => (
                    <div key={a} className="rounded-lg bg-surface-2 py-1.5">
                      <div className="text-[10px] uppercase text-muted">{a}</div>
                      <div className="text-sm font-bold">{finalScores[a]}</div>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-xs text-faint">AC assumes no armour. Set your real AC and equipment on the sheet.</p>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="sticky bottom-0 mt-8 flex items-center justify-between gap-3 border-t border-line bg-bg/85 py-4 backdrop-blur-xl">
        <Button variant="ghost" onClick={() => (step === 0 ? navigate(-1) : go(step - 1))}><ArrowLeft className="h-4 w-4" />{step === 0 ? 'Cancel' : 'Back'}</Button>
        {step === 3 && method !== 'pointbuy' && !assignmentComplete && <span className="hidden text-xs text-muted sm:block">Assign a score to every ability</span>}
        {step < STEPS.length - 1 ? (
          <Button variant="primary" onClick={() => go(step + 1)} disabled={!canNext}>Next: {STEPS[step + 1]}<ArrowRight className="h-4 w-4" /></Button>
        ) : (
          <Button variant="primary" onClick={create} disabled={!canNext} loading={saving}><Sparkles className="h-4 w-4" />Create character</Button>
        )}
      </div>
    </div>
  );
}

function ChoiceCard({ active, onClick, icon, title, body, meta, extra }: { active: boolean; onClick: () => void; icon?: string; title: string; body: string; meta: string[]; extra?: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx('card relative flex cursor-pointer flex-col items-start p-4 text-left transition', active ? 'border-gold/60 bg-gold/[0.06] shadow-[0_0_0_1px_rgba(233,180,76,0.3)]' : 'card-hover')}>
      {active && <span className="absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-full bg-gold text-[#1b1305]"><Check className="h-3 w-3" strokeWidth={3} /></span>}
      <div className="flex items-center gap-3">
        {icon && <span className="text-2xl">{icon}</span>}
        <span className="text-base font-semibold">{title}</span>
      </div>
      <p className="mt-2 text-sm text-muted">{body}</p>
      {extra && <p className="mt-1.5 text-xs text-gold-soft/90">{extra}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">{meta.map((m) => <span key={m} className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-muted">{m}</span>)}</div>
    </button>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx('flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition', active ? 'border-gold/60 bg-gold/15 text-gold-soft' : 'border-line bg-surface-2 text-muted hover:text-ink')}>
      {active && <Check className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-surface-2 py-2">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
    </div>
  );
}

/** Link to the homebrew workshop. Opens in a new tab so the character in progress isn't lost. */
function MakeOwn({ kind, label }: { kind: string; label: string }) {
  return (
    <a href={`/homebrew?new=${kind}`} target="_blank" rel="noreferrer"
      className="grid min-h-[96px] place-items-center rounded-2xl border border-dashed border-arcane/40 p-4 text-center text-sm font-semibold text-arcane transition hover:border-arcane hover:bg-arcane/5">
      <span>+ {label}<span className="mt-1 block text-xs font-normal text-muted">Opens the homebrew workshop in a new tab. Come back here when it is saved.</span></span>
    </a>
  );
}

/** "Not sure? Answer four questions" — ranks the classes by what sounds fun. */
function ClassQuiz({ onPick, picked }: { onPick: (name: string) => void; picked: string }) {
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<number[]>(() => CLASS_QUIZ.map(() => -1));
  const done = answers.every((a) => a >= 0);
  const top = done ? rankClasses(answers, Object.keys(CLASSES).filter((c) => CLASS_GUIDE[c])).slice(0, 3) : [];
  return (
    <div className="card overflow-hidden border-gold/30">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 p-4 text-left">
        <Sparkles className="h-5 w-5 shrink-0 text-gold" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">New to D&D? Help me choose</span>
          <span className="block text-xs text-muted">Four quick questions, then we suggest the classes you will enjoy most.</span>
        </span>
        <ChevronDown className={cx('h-4 w-4 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-5 border-t border-line p-4">
          {CLASS_QUIZ.map((q, qi) => (
            <div key={qi}>
              <p className="mb-2 text-sm font-semibold">{qi + 1}. {q.q}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {q.options.map((o, oi) => (
                  <button key={oi} onClick={() => setAnswers((a) => a.map((x, i) => (i === qi ? oi : x)))} aria-pressed={answers[qi] === oi}
                    className={cx('cursor-pointer rounded-xl border px-3 py-2.5 text-left text-sm transition touch:py-3',
                      answers[qi] === oi ? 'border-gold/60 bg-gold/10 text-ink' : 'border-line bg-surface-2/60 text-muted hover:text-ink')}>
                    <span className="font-medium">{o.label}</span>
                    {o.hint && <span className="block text-xs text-faint">{o.hint}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {done ? (
            <div>
              <p className="mb-2 text-sm font-semibold text-gold">You might love…</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {top.map((t, i) => {
                  const c = CLASSES[t.name];
                  const g = CLASS_GUIDE[t.name];
                  return (
                    <button key={t.name} onClick={() => onPick(t.name)}
                      className={cx('cursor-pointer rounded-xl border p-3 text-left transition', picked === t.name ? 'border-gold/60 bg-gold/10' : 'border-line bg-surface-2/60 hover:border-line-strong')}>
                      <span className="flex items-center gap-2 font-semibold"><span className="text-xl">{c.icon}</span>{t.name}{i === 0 && <Badge tone="gold">Best match</Badge>}</span>
                      <span className="mt-1 block text-xs text-muted">Good if you like {g.goodFor}. {COMPLEXITY_LABEL[g.complexity]}.</span>
                      <span className="mt-2 block text-xs font-semibold text-gold">{picked === t.name ? 'Picked ✓' : 'Pick this'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : <p className="text-xs text-faint">Answer all four to see your matches.</p>}
        </div>
      )}
    </div>
  );
}
