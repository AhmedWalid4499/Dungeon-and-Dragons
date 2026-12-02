import { useState } from 'react';
import { toast } from 'sonner';
import { Bell, BellOff, Download, Smartphone, Volume2 } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { isIos, isStandalone, useInstallPrompt, usePush } from '../lib/push';
import { useDiceSettings } from '../lib/sound';
import { Badge, Button, SectionTitle, Toggle } from './ui';

/** Notifications, install-as-app and dice preferences (Account page). */
export function AppSettingsCard() {
  const push = usePush();
  const { canInstall, install } = useInstallPrompt();
  const dice = useDiceSettings();
  const standalone = isStandalone();
  const [testing, setTesting] = useState(false);

  async function toggle() {
    try {
      if (push.subscribed) {
        await push.disable();
        toast('Notifications turned off on this device');
      } else {
        await push.enable();
        toast.success("Notifications on! You'll get a buzz when it's your turn.");
      }
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <div className="card space-y-5 p-5">
      <SectionTitle icon={<Smartphone className="h-4 w-4" />}>App & notifications</SectionTitle>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-medium">{push.subscribed ? <Bell className="h-4 w-4 text-gold" /> : <BellOff className="h-4 w-4 text-muted" />}Push notifications</div>
            <p className="text-sm text-muted">“It's your turn!”, whispers, new handouts and session reminders, even when the site is closed.</p>
          </div>
          {push.supported ? (
            <Button variant={push.subscribed ? 'secondary' : 'primary'} loading={push.busy} onClick={toggle} disabled={push.subscribed === null}>
              {push.subscribed ? 'Turn off' : 'Turn on'}
            </Button>
          ) : (
            <Badge tone="idle">Not supported here</Badge>
          )}
        </div>
        {push.subscribed && (
          <Button size="sm" variant="ghost" loading={testing} onClick={async () => {
            setTesting(true);
            try {
              const r = await api.post<{ sent: number }>('/push/test');
              toast(r.sent ? 'Test sent. It should pop up in a moment.' : 'Nothing was sent. Try turning notifications off and on again.');
            } catch (e) {
              toast.error(errMsg(e));
            } finally {
              setTesting(false);
            }
          }}>Send a test notification</Button>
        )}
        {!push.supported && isIos() && !standalone && (
          <p className="text-xs text-faint">On iPhone and iPad, first add the site to your Home Screen (below), then open it from there to turn notifications on.</p>
        )}
        {push.permission === 'denied' && push.supported && <p className="text-xs text-warn">Notifications are blocked for this site. Allow them in your browser's site settings.</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-medium"><Download className="h-4 w-4 text-muted" />Install as an app</div>
          <p className="text-sm text-muted">
            {standalone
              ? "You're using the installed app. 🎉"
              : isIos()
                ? 'In Safari, tap Share, then “Add to Home Screen”.'
                : canInstall
                  ? 'Get an app icon on your phone or desktop, with no browser bars.'
                  : 'In your browser menu, choose “Install app” or “Add to Home screen”.'}
          </p>
        </div>
        {canInstall && !standalone && <Button onClick={() => install()}><Download className="h-4 w-4" />Install</Button>}
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <div className="flex items-center gap-2 font-medium"><Volume2 className="h-4 w-4 text-muted" />Dice</div>
        <Toggle checked={dice.sound} onChange={(v) => dice.set({ sound: v })} label={<span className="text-sm">Roll sounds</span>} />
        <Toggle checked={dice.animate} onChange={(v) => dice.set({ animate: v })} label={<span className="text-sm">Animated dice</span>} />
      </div>
    </div>
  );
}
