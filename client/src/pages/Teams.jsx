import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { confirmAction, Icon, initials } from '../components/ui.jsx';

const ROLES = [
  ['manager', 'Manager'],
  ['sales_executive', 'Sales Executive'],
  ['support', 'Support'],
];
const ROLE_LABELS = { owner: 'Owner', manager: 'Manager', sales_executive: 'Sales Executive', support: 'Support' };
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => new Date().toISOString().slice(0, 7);
const emptyForm = () => ({
  name: '', email: '', phone: '', role: 'sales_executive', joining_date: '',
  monthly_salary: '', monthly_incentive: '', monthly_deductions: '',
});
const amount = value => Number(value || 0);

export default function Teams({ me, say, go }) {
  const canEdit = me?.user?.role === 'owner';
  const [members, setMembers] = useState([]);
  const canViewPayroll = canEdit || members.some(member => Object.hasOwn(member, 'monthly_salary'));
  const [month, setMonth] = useState(thisMonth);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [drafts, setDrafts] = useState({});
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setMembers(await api.team(month));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [month]);

  useEffect(() => {
    refresh();
    return api.on('conversation', refresh);
  }, [refresh]);

  const active = members.filter(member => member.account_status === 'active');
  const salaryCost = active.reduce((sum, member) =>
    sum + amount(member.monthly_salary) + amount(member.monthly_incentive) - amount(member.monthly_deductions), 0);
  const paidCost = active.filter(member => member.payment_status === 'paid').reduce((sum, member) =>
    sum + amount(member.monthly_salary) + amount(member.monthly_incentive) - amount(member.monthly_deductions), 0);

  const updateForm = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const submitMember = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const body = {
        ...form,
        joining_date: form.joining_date || undefined,
        monthly_salary: amount(form.monthly_salary),
        monthly_incentive: amount(form.monthly_incentive),
        monthly_deductions: amount(form.monthly_deductions),
      };
      if (editingId) {
        if (form.role === 'owner') {
          delete body.role;
          delete body.account_status;
        }
        await api.updateTeamMember(editingId, body);
        say('Team member updated');
      } else {
        const member = await api.addMember(body);
        if (member.inviteToken && api.mode === 'real') {
          setInvite({
            name: member.name,
            email: member.email,
            expires: member.invite_expires_at,
            url: `${window.location.origin}${window.location.pathname}#invite=${member.inviteToken}`,
          });
        }
        say(api.mode === 'demo' ? 'Demo team member added' : 'Invitation created. Copy the link to share it securely.');
      }
      setForm(emptyForm());
      setEditingId('');
      await refresh();
    } catch (e) {
      say(e.message);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = member => {
    setEditingId(member.id);
    setForm({
      name: member.name || '',
      email: member.email || '',
      phone: member.phone || '',
      role: member.role,
      joining_date: member.joining_date || '',
      ...(member.account_status !== 'pending' ? { account_status: member.account_status } : {}),
      monthly_salary: String(member.monthly_salary ?? 0),
      monthly_incentive: String(member.monthly_incentive ?? 0),
      monthly_deductions: String(member.monthly_deductions ?? 0),
    });
  };

  const changeStatus = async member => {
    const next = member.account_status === 'inactive' ? 'active' : 'inactive';
    const ok = await confirmAction(`${next === 'inactive' ? 'Deactivate' : 'Reactivate'} ${member.name}?`, next === 'inactive' ? 'Deactivate' : 'Reactivate');
    if (!ok) return;
    try {
      if (next === 'inactive') await api.removeMember(member.id);
      else await api.updateTeamMember(member.id, { account_status: 'active' });
      await refresh();
      say(`${member.name} ${next === 'inactive' ? 'deactivated' : 'reactivated'}`);
    } catch (e) { say(e.message); }
  };

  const createInvite = async member => {
    try {
      const result = await api.resendTeamInvite(member.id);
      setInvite({
        name: result.name,
        email: result.email,
        expires: result.invite_expires_at,
        url: `${window.location.origin}${window.location.pathname}#invite=${result.inviteToken}`,
      });
      await refresh();
    } catch (e) { say(e.message); }
  };

  const paymentDraft = member => drafts[member.id] || {
    status: member.payment_status || 'pending',
    payment_date: member.payment_date || today(),
    payment_mode: member.payment_mode || 'bank_transfer',
    notes: member.payment_notes || '',
  };
  const updatePaymentDraft = (id, key, value) => {
    const member = members.find(item => item.id === id);
    setDrafts(current => ({ ...current, [id]: { ...paymentDraft(member), [key]: value } }));
  };
  const savePayment = async member => {
    const draft = paymentDraft(member);
    try {
      await api.updateSalaryPayment(member.id, {
        month,
        status: draft.status,
        payment_date: draft.status === 'paid' ? draft.payment_date : null,
        payment_mode: draft.payment_mode,
        notes: draft.notes,
      });
      await refresh();
      say(`Salary record saved for ${member.name}`);
    } catch (e) { say(e.message); }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(invite.url);
      say('Invitation link copied');
    } catch (e) {
      setError(`Could not copy the invitation link: ${e.message}`);
    }
  };

  const exportPayroll = async () => {
    try { await api.exportTeamPayroll(month); }
    catch (e) { say(e.message); }
  };

  return (
    <div className="page teams-page"><div className="pagehead"><h1>Teams</h1><span className="muted">{active.length} active · {members.length} member{members.length===1?"":"s"}</span></div>
      {error && <div className="note error" role="alert">{error}</div>}

      <div className="team-summary">
        <section className="card team-stat"><span className="eyebrow">Total headcount</span><b>{members.length}</b><span className="muted">including owner, pending and inactive</span></section>
        <section className="card team-stat"><span className="eyebrow">Active members</span><b>{active.length}</b><span className="muted">can sign in and work leads</span></section>
        {canViewPayroll && <section className="card team-stat"><span className="eyebrow">Monthly salary cost</span><b>₹{salaryCost.toLocaleString('en-IN')}</b><span className="muted">{month}</span></section>}
        {canViewPayroll && <section className="card team-stat"><span className="eyebrow">Paid this month</span><b>₹{paidCost.toLocaleString('en-IN')}</b><span className="muted">pending ₹{Math.max(0, salaryCost - paidCost).toLocaleString('en-IN')}</span></section>}
      </div>

      <section className="card team-panel">
        <div className="card-h">
          <div><h2>Team members</h2><p className="muted">Invite staff to log in. Invitation links expire after 7 days.</p></div>
          <div className="team-toolbar">
            <label className="field team-month"><span>Payroll month</span><input className="input" type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
            {canViewPayroll && <button className="btn" onClick={exportPayroll}><Icon name="download" />Export CSV</button>}
          </div>
        </div>

        {invite && (
          <div className="team-invite note">
            <div><b>Invite link for {invite.name}</b><span className="muted">{invite.email} · expires {invite.expires ? new Date(invite.expires).toLocaleDateString() : 'in 7 days'}</span></div>
            {api.mode === 'real' ? <div className="team-invite-link"><input className="input" readOnly value={invite.url} aria-label="Invitation link" /><button className="btn" onClick={copyInvite}><Icon name="copy" />Copy link</button></div> : <span className="muted">Demo invitations are simulated.</span>}
            <button className="iconbtn" aria-label="Dismiss invitation link" onClick={() => setInvite(null)}><Icon name="x" /></button>
          </div>
        )}

        <div className="tablewrap">
          <table className="team-table">
            <thead><tr>
              <th>Member</th><th>Role</th><th>Phone</th><th>Joined</th><th>Account</th>
              {canViewPayroll && <><th>Salary</th><th>Incentive</th><th>Deductions</th><th>Monthly cost</th></>}
              <th>Leads</th><th>Calls</th><th>Converted</th>{canViewPayroll && <th>Payment · {month}</th>}<th />
            </tr></thead>
            <tbody>{members.map(member => {
              const payment = paymentDraft(member);
              const cost = amount(member.monthly_salary) + amount(member.monthly_incentive) - amount(member.monthly_deductions);
              return <tr key={member.id}>
                <td><div className="team-person"><span className="av">{initials(member.name)}</span><span><b>{member.name}</b><small>{member.email}</small></span></div></td>
                <td>{ROLE_LABELS[member.role] || member.role}</td>
                <td>{member.phone || '—'}</td>
                <td>{member.joining_date || '—'}</td>
                <td><span className={`team-status ${member.account_status}`}>{member.account_status}</span></td>
                {canViewPayroll && <><td>₹{amount(member.monthly_salary).toLocaleString('en-IN')}</td>
                <td>₹{amount(member.monthly_incentive).toLocaleString('en-IN')}</td>
                <td>₹{amount(member.monthly_deductions).toLocaleString('en-IN')}</td>
                <td><b>₹{cost.toLocaleString('en-IN')}</b></td></>}
                <td>{member.leads_assigned || 0}</td>
                <td>{member.calls_made || 0}</td>
                <td>{member.leads_converted || 0}</td>
                {canViewPayroll && <td>
                  {canEdit ? <div className="team-payment">
                    <select className="select" aria-label={`Salary status for ${member.name}`} value={payment.status} onChange={e => updatePaymentDraft(member.id, 'status', e.target.value)}>
                      <option value="pending">Pending</option><option value="paid">Paid</option>
                    </select>
                    {payment.status === 'paid' && <>
                      <input className="input" aria-label={`Payment date for ${member.name}`} type="date" value={payment.payment_date} onChange={e => updatePaymentDraft(member.id, 'payment_date', e.target.value)} />
                      <select className="select" aria-label={`Payment mode for ${member.name}`} value={payment.payment_mode} onChange={e => updatePaymentDraft(member.id, 'payment_mode', e.target.value)}>
                        <option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option>
                      </select>
                      <input className="input" aria-label={`Payment notes for ${member.name}`} placeholder="Notes" value={payment.notes} onChange={e => updatePaymentDraft(member.id, 'notes', e.target.value)} />
                    </>}
                    <button className="btn sm" onClick={() => savePayment(member)}>Save</button>
                  </div> : <div className="team-payment-read">
                    <b>{member.payment_status === 'paid' ? 'Paid' : 'Pending'}</b>
                    {member.payment_date && <small>{member.payment_date} · {member.payment_mode?.replaceAll('_',' ')}</small>}
                    {member.payment_notes && <small>{member.payment_notes}</small>}
                  </div>}
                </td>}
                <td><div className="team-row-actions">
                  {canEdit && <button className="btn sm" onClick={() => startEdit(member)}>Edit</button>}
                  {canEdit && (member.account_status === 'pending' || (member.account_status === 'inactive' && !member.invite_accepted)) &&
                    <button className="btn sm" onClick={() => createInvite(member)}>New invite</button>}
                  {canEdit && member.role !== 'owner' && member.account_status === 'active' &&
                    <button className="btn sm ghost" onClick={() => changeStatus(member)}>Deactivate</button>}
                  {canEdit && member.account_status === 'inactive' && member.invite_accepted &&
                    <button className="btn sm ghost" onClick={() => changeStatus(member)}>Reactivate</button>}
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>

      <section className="card team-assignment">
        <div><h2>Lead assignment</h2><p className="muted">Manage assignments in Leads or Positive Customers. New leads rotate across active sales executives when automatic assignment is enabled.</p></div>
        <div className="team-links"><button className="btn" onClick={() => go('leads')}>Open Leads</button><button className="btn" onClick={() => go('positive-customers')}>Positive Customers</button></div>
      </section>

      {canEdit && <section className="card team-panel">
        <div className="card-h"><div><h2>{editingId ? 'Edit member' : 'Add a team member'}</h2><p className="muted">The invitee chooses their password after opening the one-time invitation link.</p></div></div>
        <form className="team-form" onSubmit={submitMember}>
          <label className="field"><span>Name</span><input className="input" required maxLength={100} value={form.name} onChange={e => updateForm('name', e.target.value)} /></label>
          <label className="field"><span>Email</span><input className="input" required type="email" maxLength={254} value={form.email} onChange={e => updateForm('email', e.target.value)} /></label>
          <label className="field"><span>Phone</span><input className="input" maxLength={30} value={form.phone} onChange={e => updateForm('phone', e.target.value)} /></label>
          <label className="field"><span>Role</span><select className="select" disabled={form.role === 'owner'} value={form.role} onChange={e => updateForm('role', e.target.value)}>{form.role === 'owner' && <option value="owner">Owner</option>}{ROLES.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="field"><span>Joining date</span><input className="input" type="date" value={form.joining_date} onChange={e => updateForm('joining_date', e.target.value)} /></label>
          {editingId && form.account_status && <label className="field"><span>Status</span><select className="select" value={form.account_status} onChange={e => updateForm('account_status', e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
          <label className="field"><span>Monthly salary (₹)</span><input className="input" type="number" min="0" step="0.01" value={form.monthly_salary} onChange={e => updateForm('monthly_salary', e.target.value)} /></label>
          <label className="field"><span>Monthly incentive / commission (₹)</span><input className="input" type="number" min="0" step="0.01" value={form.monthly_incentive} onChange={e => updateForm('monthly_incentive', e.target.value)} /></label>
          <label className="field"><span>Monthly deductions (₹)</span><input className="input" type="number" min="0" step="0.01" value={form.monthly_deductions} onChange={e => updateForm('monthly_deductions', e.target.value)} /></label>
          <div className="team-form-actions">
            <button className="btn ink" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Create invite'}</button>
            {editingId && <button type="button" className="btn ghost" onClick={() => { setEditingId(''); setForm(emptyForm()); }}>Cancel</button>}
          </div>
        </form>
      </section>}
    </div>
  );
}
