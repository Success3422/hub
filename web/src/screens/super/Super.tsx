import { useState } from 'react';
import { Button, ConfirmButton, SmallButton } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { Field } from '../../components/ui/Controls';
import { Avatar, Card, EmptyState, Gate, ListRow, Pill } from '../../components/ui/Card';
import { FlowTitle, ScreenHeader } from '../../components/layout/Layout';
import { useApi } from '../../api/context';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { getPending, setPending } from '../../lib/pending';
import { shortDate } from '../../lib/format';
import { useToast } from '../../state/toast';

export function SuperQueue() {
  const nav = useNav();
  const state = useLoad((a) => a.platform.queue());
  return (
    <>
      <ScreenHeader title="Verification queue" />
      <Gate state={state} skeletons={2}>{(list) => list.length === 0
        ? <EmptyState title="Nothing waiting" text="New church registrations appear here for review." />
        : <Card>{list.map((c) => (
            <ListRow key={c.id} lead={<Avatar name={c.name} style={{ background: 'var(--amber)' }} />} title={c.name} sub={`Submitted ${shortDate(c.submittedAt)}`}
              right={c.status === 'pending' ? <SmallButton onClick={() => { setPending('submissionId', c.id); nav.go('rev'); }}>Open review</SmallButton> : <Pill tone={c.status === 'verified' ? 'ok' : 'e'}>{c.status === 'verified' ? 'Approved' : 'Rejected'}</Pill>} />
          ))}</Card>}</Gate>
    </>
  );
}

export function ReviewChurchScreen() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const id = getPending('submissionId');
  const state = useLoad((a) => a.platform.submission(id), [id]);
  const [reason, setReason] = useState('');
  const decide = async (approve: boolean) => {
    if (!approve && !reason.trim()) { toast('Couldn’t reject: add a reason so the church can fix it'); return; }
    try { await api.platform.decide(id, { approve, reason: reason.trim() || undefined }); nav.exit('super', 'queue', approve ? 'Church approved' : 'Church rejected'); }
    catch (e) { toast(`Couldn’t save the decision: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="Review church" onBack={() => nav.exit('super', 'queue')} />
      {state.data === null ? <div style={{ margin: '0 -16px' }}><EmptyState title={state.loading ? 'Loading…' : 'Submission not found'} text={state.error ?? 'Go back to the queue and open one to review.'} /></div> : (
        <>
          <div style={{ margin: '0 -16px' }}>
            <Card style={{ marginTop: 16 }}>
              <h3>{state.data.name}</h3>
              <ListRow title="Denomination" right={<b>{state.data.denomination}</b>} />
              <ListRow title="Address" right={<b>{state.data.address}</b>} />
              <ListRow title="Submitted" right={<b>{shortDate(state.data.submittedAt)}</b>} />
            </Card>
          </div>
          {state.data.documents.map((d) => <div key={d} className="up2" style={{ marginTop: 12 }}><Icon name="file" /><br />{d}</div>)}
          <Field label="Reason (needed to reject)" value={reason} onChange={setReason} />
          <Button onClick={() => decide(true)}>Approve</Button>
          <div style={{ textAlign: 'center', marginTop: 8 }}><ConfirmButton variant="danger" label="Reject" onConfirm={() => decide(false)} /></div>
        </>
      )}
    </>
  );
}

export function SuperChurches() {
  const state = useLoad((a) => a.platform.churches());
  return (
    <>
      <ScreenHeader title="Churches" />
      <Gate state={state} skeletons={2}>{(list) => list.length === 0
        ? <EmptyState title="No verified churches yet" text="Churches appear here once they are approved." />
        : <Card>{list.map((m) => <ListRow key={m.church.id} lead={<Avatar name={m.church.name} />} title={m.church.name} sub={`${m.memberCount ?? 0} members, verified`} right={<Pill tone="ok">Verified</Pill>} />)}</Card>}</Gate>
    </>
  );
}
