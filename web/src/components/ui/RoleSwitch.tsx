import { ROLE_LABEL, TABS } from '../../config-tabs';
import { useNav } from '../../hooks/useNav';
import { useSession } from '../../state/session';
import { SmallButton } from './Button';
import { Card } from './Card';

/** Switch between the views this account may open (e.g. super admin,
 * church admin, member). Hidden when there is only one view, and in
 * demo mode where the demo bar already does this. */
export function RoleSwitch() {
  const s = useSession(), nav = useNav();
  if (s.demo || s.roles.length < 2) return null;
  return (
    <Card>
      <h3>Switch view</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {s.roles.map((r) => (
          <SmallButton key={r} variant={s.role === r ? 'solid' : 'outline'}
            onClick={() => { s.setRole(r); nav.tab(r, TABS[r][0].slug); }}>
            {ROLE_LABEL[r]}
          </SmallButton>
        ))}
      </div>
    </Card>
  );
}
