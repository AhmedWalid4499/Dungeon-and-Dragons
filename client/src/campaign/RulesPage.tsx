import { useState } from 'react';
import { Scale, Search } from 'lucide-react';
import { ACTIONS, CONDITIONS, COVER, DCS, RESTS, SRD_ATTRIBUTION } from '@shared/rules';
import { Input, PageHeader, SectionTitle } from '../components/ui';

export default function RulesPage() {
  const [q, setQ] = useState('');
  const match = (...s: string[]) => !q || s.some((x) => x.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader icon={<Scale className="h-7 w-7" />} title="Quick rules" subtitle="The rules you look up most at the table (2024 rules)." />
      <div className="relative mb-6 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rules… (e.g. prone, cover)" className="pl-9" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <div className="card p-5">
            <SectionTitle>Difficulty class</SectionTitle>
            <div className="space-y-1">
              {DCS.filter(([t]) => match(t, 'dc difficulty')).map(([t, dc]) => (
                <div key={t} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm odd:bg-white/[0.03]"><span>{t}</span><span className="font-bold tabular-nums text-gold">{dc}</span></div>
              ))}
            </div>
          </div>
          <div className="card p-5">
            <SectionTitle>Cover</SectionTitle>
            {COVER.filter(([a, b]) => match(a, b)).map(([a, b]) => <Row key={a} name={a} text={b} />)}
          </div>
          <div className="card p-5">
            <SectionTitle>Rests and dying</SectionTitle>
            {RESTS.filter(([a, b]) => match(a, b)).map(([a, b]) => <Row key={a} name={a} text={b} />)}
          </div>
        </div>
        <div className="card p-5 lg:col-span-1">
          <SectionTitle>Conditions</SectionTitle>
          {CONDITIONS.filter((c) => match(c.name, c.text)).map((c) => <Row key={c.name} name={c.name} text={c.text} />)}
        </div>
        <div className="card p-5">
          <SectionTitle>Actions in combat</SectionTitle>
          {ACTIONS.filter(([a, b]) => match(a, b)).map(([a, b]) => <Row key={a} name={a} text={b} />)}
        </div>
      </div>
      <p className="mt-8 text-xs text-faint">{SRD_ATTRIBUTION}</p>
    </div>
  );
}

function Row({ name, text }: { name: string; text: string }) {
  return (
    <div className="border-b border-line/60 py-2.5 last:border-0">
      <div className="text-sm font-semibold">{name}</div>
      <div className="mt-0.5 text-sm text-muted">{text}</div>
    </div>
  );
}
