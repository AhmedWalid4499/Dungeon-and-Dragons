import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { ABILITIES, ABILITY_NAMES, CLASSES, SKILLS, SKILL_KEYS, fmtMod, mod, profBonus, spellSlotsFor } from '@shared/rules';
import { initiativeOf, passivePerception, saveBonus, skillBonus, spellAttack, spellSaveDc } from '@shared/character';
import { useCharacter } from '../lib/queries';
import { imageUrl } from '../lib/image';
import { useSpellIndex } from '../components/spells';
import { itemSummary, useItemIndex } from '../components/items';
import { PageLoader } from '../components/ui';

/** A clean, ink-friendly character sheet that opens the print dialog (choose "Save as PDF"). */
export default function PrintCharacter() {
  const { id = '' } = useParams();
  const { data: ch, isLoading } = useCharacter(id);
  const spells = useSpellIndex();
  const items = useItemIndex();
  const printed = useRef(false);
  const ready = !!ch && spells.size > 0 && items.size > 0;

  useEffect(() => {
    if (!ready || printed.current) return;
    printed.current = true;
    document.title = `${ch!.data.name} – character sheet`;
    // Give the portrait a moment to load before opening the dialog.
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, [ready, ch]);

  if (isLoading) return <PageLoader />;
  if (!ch) return <p className="p-8 text-muted">Character not found.</p>;
  const d = ch.data;
  const pb = profBonus(d.level);
  const cls = CLASSES[d.className];
  const dc = spellSaveDc(d);
  const atk = spellAttack(d);
  const slots = spellSlotsFor(d.className, d.level);
  const spellsByLevel = new Map<number, typeof d.spells>();
  for (const s of [...d.spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))) {
    spellsByLevel.set(s.level, [...(spellsByLevel.get(s.level) ?? []), s]);
  }
  const p = d.personality ?? {};

  return (
    <div className="print-page min-h-dvh bg-[#f4efe4] text-[#1d1a14]">
      <div className="no-print sticky top-0 z-10 flex items-center gap-3 border-b border-black/10 bg-[#f4efe4]/90 px-4 py-3 backdrop-blur">
        <Link to={`/characters/${ch.id}`} className="flex items-center gap-1 text-sm font-medium text-[#5b4a30] hover:underline"><ArrowLeft className="h-4 w-4" />Back to sheet</Link>
        <span className="text-xs text-[#5b4a30]">Tip: choose <b>Save as PDF</b> as the printer.</span>
        <button onClick={() => window.print()} className="ml-auto flex cursor-pointer items-center gap-2 rounded-lg bg-[#1d1a14] px-3 py-1.5 text-sm font-semibold text-[#f4efe4]"><Printer className="h-4 w-4" />Print / Save PDF</button>
      </div>

      <div className="mx-auto max-w-[800px] p-6 text-[12px] leading-snug print:max-w-none print:p-0">
        <header className="flex items-center gap-4 border-b-2 border-[#1d1a14] pb-3">
          {d.portrait ? (
            <img src={imageUrl(d.portrait)} alt="" className="h-20 w-20 rounded-full border-2 border-[#1d1a14] object-cover" />
          ) : (
            <div className="grid h-20 w-20 place-items-center rounded-full border-2 border-[#1d1a14] text-3xl" style={{ background: d.color }}>{d.icon}</div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="font-serif text-3xl font-bold">{d.name}</h1>
            <p>Level {d.level} {d.species} {d.className}{d.subclass ? ` (${d.subclass})` : ''} · {d.background}{d.alignment ? ` · ${d.alignment}` : ''}</p>
            <p className="text-[#5b4a30]">{ch.ownerName ? `Played by ${ch.ownerName}` : ''}{ch.campaignName ? ` · ${ch.campaignName}` : ''}</p>
          </div>
          <div className="text-right text-[10px] uppercase tracking-wider text-[#5b4a30]">Desperate Housewives D&amp;D</div>
        </header>

        <section className="mt-3 grid grid-cols-6 gap-2">
          {[
            ['Armor Class', d.ac], ['Hit Points', `${d.hp} / ${d.maxHp}${d.tempHp ? ` (+${d.tempHp})` : ''}`], ['Initiative', fmtMod(initiativeOf(d))],
            ['Speed', `${d.speed} ft`], ['Proficiency', fmtMod(pb)], ['Hit Dice', `${d.level - d.hitDiceUsed}/${d.level} d${cls?.hitDie ?? 8}`],
          ].map(([k, v]) => <Box key={k as string} label={k as string} value={v} />)}
        </section>

        <section className="mt-2 grid grid-cols-6 gap-2">
          {ABILITIES.map((a) => (
            <div key={a} className="rounded-lg border border-[#1d1a14] p-1.5 text-center">
              <div className="text-[9px] font-bold uppercase">{ABILITY_NAMES[a]}</div>
              <div className="text-xl font-bold">{fmtMod(mod(d.abilities[a]))}</div>
              <div className="mx-auto w-10 rounded-full border border-[#1d1a14]/50 text-[10px]">{d.abilities[a]}</div>
            </div>
          ))}
        </section>

        <div className="mt-3 grid grid-cols-[1fr_1.4fr] gap-4">
          <div className="space-y-3">
            <Section title="Saving throws">
              {ABILITIES.map((a) => <Line key={a} dot={d.saveProfs.includes(a)} label={ABILITY_NAMES[a]} value={fmtMod(saveBonus(d, a))} />)}
            </Section>
            <Section title={`Skills · Passive Perception ${passivePerception(d)}`}>
              {SKILL_KEYS.map((s) => <Line key={s} dot={d.skillProfs.includes(s)} double={d.expertise.includes(s)} label={`${SKILLS[s].name} (${SKILLS[s].ability})`} value={fmtMod(skillBonus(d, s))} />)}
            </Section>
            {(d.languages || d.proficiencies) && (
              <Section title="Proficiencies & languages">
                {d.proficiencies && <p><b>Training:</b> {d.proficiencies}</p>}
                {d.languages && <p><b>Languages:</b> {d.languages}</p>}
              </Section>
            )}
            {(d.conditions.length > 0 || d.exhaustion > 0) && (
              <Section title="Conditions">
                <p>{[...d.conditions, d.exhaustion ? `Exhaustion ${d.exhaustion}` : ''].filter(Boolean).join(', ')}</p>
              </Section>
            )}
          </div>

          <div className="space-y-3">
            <Section title="Attacks">
              {d.attacks.length === 0 ? <p className="text-[#5b4a30]">None listed.</p> : (
                <table className="w-full">
                  <thead><tr className="text-left text-[9px] uppercase text-[#5b4a30]"><th>Name</th><th>To hit</th><th>Damage</th></tr></thead>
                  <tbody>{d.attacks.map((a) => <tr key={a.id} className="border-t border-black/10"><td className="py-0.5 font-semibold">{a.name}</td><td>{a.bonus}</td><td>{a.damage} {a.damageType}</td></tr>)}</tbody>
                </table>
              )}
            </Section>

            {(d.spells.length > 0 || dc) && (
              <Section title={`Spells${dc ? ` · Save DC ${dc} · Attack ${fmtMod(atk!)}` : ''}`}>
                {slots.some(Boolean) && (
                  <p className="mb-1 text-[#5b4a30]">Slots: {slots.map((n, i) => (n ? `${ordinal(i + 1)} ${'○'.repeat(n)}` : '')).filter(Boolean).join('   ')}</p>
                )}
                {[...spellsByLevel.entries()].map(([lvl, list]) => (
                  <p key={lvl} className="mb-0.5"><b>{lvl === 0 ? 'Cantrips' : `${ordinal(lvl)} level`}:</b>{' '}
                    {list.map((s) => {
                      const srd = s.srdId ? spells.get(s.srdId) : undefined;
                      const tag = srd ? [srd.concentration && 'C', srd.ritual && 'R'].filter(Boolean).join('') : '';
                      return `${s.prepared && lvl > 0 ? '● ' : ''}${s.name}${tag ? ` (${tag})` : ''}`;
                    }).join(', ')}
                  </p>
                ))}
              </Section>
            )}

            <Section title={`Equipment · ${(['pp', 'gp', 'ep', 'sp', 'cp'] as const).filter((c) => d.coins[c]).map((c) => `${d.coins[c]} ${c}`).join(' ') || 'no coin'}`}>
              {d.inventory.length === 0 ? <p className="text-[#5b4a30]">Empty pack.</p> : (
                <ul className="columns-2 gap-4">
                  {d.inventory.map((it) => {
                    const srd = it.srdId ? items.get(it.srdId) : undefined;
                    return (
                      <li key={it.id} className="break-inside-avoid">
                        {it.equipped ? '● ' : ''}{it.name}{it.qty !== 1 ? ` ×${it.qty}` : ''}
                        {srd && (srd.dmg || srd.ac !== undefined || srd.cat === 'Magic') && <span className="text-[10px] text-[#5b4a30]"> ({itemSummary(srd).split(' · ').slice(0, 2).join(' · ')})</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            {d.features.length > 0 && (
              <Section title="Features & traits">
                {d.features.map((f) => (
                  <p key={f.id} className="mb-1"><b>{f.name}</b>{f.uses ? ` (${f.uses - (f.used ?? 0)}/${f.uses} uses)` : ''}{f.source ? <span className="text-[#5b4a30]"> · {f.source}</span> : null}{f.text ? `. ${f.text}` : ''}</p>
                ))}
              </Section>
            )}
          </div>
        </div>

        {(p.traits || p.ideals || p.bonds || p.flaws || d.appearance || d.backstory) && (
          <div className="mt-3 break-before-auto space-y-3">
            {(p.traits || p.ideals || p.bonds || p.flaws) && (
              <Section title="Personality">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {(['traits', 'ideals', 'bonds', 'flaws'] as const).filter((k) => p[k]).map((k) => <p key={k}><b className="capitalize">{k}:</b> {p[k]}</p>)}
                </div>
              </Section>
            )}
            {d.appearance && <Section title="Appearance"><p className="whitespace-pre-wrap">{d.appearance}</p></Section>}
            {d.backstory && <Section title="Backstory"><p className="whitespace-pre-wrap">{d.backstory}</p></Section>}
          </div>
        )}
      </div>
    </div>
  );
}

const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

function Box({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-[#1d1a14] p-1.5 text-center">
      <div className="text-[9px] font-bold uppercase">{label}</div>
      <div className="text-base font-bold">{value}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid rounded-lg border border-[#1d1a14]/60 p-2">
      <h2 className="mb-1 border-b border-[#1d1a14]/30 pb-0.5 text-[10px] font-bold uppercase tracking-wider">{title}</h2>
      {children}
    </section>
  );
}

function Line({ dot, double, label, value }: { dot: boolean; double?: boolean; label: string; value: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-3 text-[9px]">{double ? '◉' : dot ? '●' : '○'}</span>
      <span className="flex-1">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
  );
}
