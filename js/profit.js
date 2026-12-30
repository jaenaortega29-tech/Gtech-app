// Profit per project: what the work is worth, what has been spent, what the client has paid, and where the job is heading.
async function profitTab(el) {
  const inc = !!el._ledger, T = t => db.from(t).select('*').eq('site_id', SITE);
  const [cf, rc, dl, lp, sp, sb, inv, cp, bp, pg] = await Promise.all([contractFigures(), T('v_receipt_costs'), T('daily_labour'), T('labour_payments'), T('subcontract_payments'), T('site_bills'), T('invoices'), T('client_payments'), T('boq_payments'), T('v_boq_progress')]);
  const g = r => r.data || [], sm = (r, k) => sum(g(r), k);
  const lines = [['Materials received on site', sm(rc, 'total_cost')], ['Daily labour paid', sm(dl, 'amount_paid')], ['Labour payments', sm(lp, 'amount')], ['Subcontractors paid', sm(sp, 'amount')],
    ['Site bills paid by the contractor', sum(g(sb).filter(b => b.paid_by === 'contractor'), 'amount_paid')]];
  if (inc) lines.push(['Payment ledger lines (BOQ payments)', sm(bp, 'amount')]);
  const spent = lines.reduce((a, l) => a + l[1], 0), earned = Math.round(sum(g(pg).filter(x => x.kind === 'main'), 'value_done')), invoiced = sm(inv, 'amount'), received = sm(cp, 'amount'),
    profit = earned - spent, margin = earned > 0 ? Math.round(profit / earned * 1000) / 10 : null, cash = received - spent, done = cf.revised > 0 ? earned / cf.revised : 0;
  const eac = done >= 0.05 ? Math.round(spent / done) : null, proj = eac != null ? cf.revised - eac : null, pm = proj != null && cf.revised > 0 ? Math.round(proj / cf.revised * 1000) / 10 : null;
  const tips = [];
  if (!cf.revised) tips.push('This project has no contract amount yet. Add it in More, Projects so the margin can be worked out.');
  if (!earned) tips.push('No work has been measured against the main BOQ yet, so the value of work done shows as zero. Record measurements first.');
  if (earned && profit < 0) tips.push(`You have spent ${KES(-profit)} more than the work done is worth so far.`);
  if (cash < 0) tips.push(`You have spent ${KES(-cash)} more than the client has paid. You are financing the site.`);
  if (earned - invoiced > 0 && earned) tips.push(`Work worth ${KES(earned - invoiced)} has not been invoiced yet.`);
  if (invoiced - received > 0) tips.push(`${KES(invoiced - received)} has been invoiced but not yet received.`);
  if (proj != null && proj < 0) tips.push(`At the current rate of spending the job will finish with a loss of about ${KES(-proj)}.`);
  const row = (a, b, c) => `<tr><td>${a}</td><td class="n">${b}</td><td>${c || ''}</td></tr>`;
  el.innerHTML = kp([['Revised contract sum', KES(cf.revised)], ['Value of work done', KES(earned)], ['Spent so far', KES(spent)], ['Profit to date', KES(profit)], ['Margin', margin != null ? margin + '%' : '-']]) +
    kp([['Invoiced', KES(invoiced)], ['Received', KES(received)], ['Cash position', KES(cash)], ['Projected cost at completion', eac != null ? KES(eac) : '-'], ['Projected profit', proj != null ? KES(proj) + (pm != null ? ' (' + pm + '%)' : '') : '-']]) +
    (tips.length ? `<div class="box">${tips.map(t => `<p>• ${esc(t)}</p>`).join('')}</div>` : '') +
    `<div class="box scroll"><h3>Where the money went</h3><table><tr><th>Cost</th><th class="n">Amount</th><th style="min-width:120px">Share</th></tr>${lines.map(l => row(esc(l[0]), Math.round(l[1]).toLocaleString(), `<div class="bar" style="margin:0"><i style="width:${spent ? Math.round(l[1] / spent * 100) : 0}%"></i></div>`)).join('')}<tr class="tot"><td>Total spent</td><td class="n">${Math.round(spent).toLocaleString()}</td><td></td></tr></table>
 <label><input type="checkbox" id="pf_l" style="width:auto" ${inc ? 'checked' : ''}> Also add payment ledger lines</label><p class="sub">Tick this only if the payment ledger holds payments that are not already recorded as materials, labour, subcontractor or bills, otherwise they are counted twice. Value of work done comes from measurements on the main BOQ. Projected cost assumes spending continues in line with the work done so far (shown once 5% of the contract is complete).</p>
 <button class="mini" id="pf_p">Download PDF</button></div>`;
  $('pf_l').onchange = e => { el._ledger = e.target.checked; profitTab(el); };
  $('pf_p').onclick = () => printHTML('Profit statement - ' + (cf.site.name || ''), kp([['Revised contract sum', KES(cf.revised)], ['Value of work done', KES(earned)], ['Spent', KES(spent)], ['Profit to date', KES(profit)], ['Margin', margin != null ? margin + '%' : '-']]) +
    tableHTML(['Cost', 'Amount'], lines.map(l => [l[0], Math.round(l[1])])) + tableHTML(['Money position', 'Amount'], [['Invoiced', Math.round(invoiced)], ['Received from client', Math.round(received)], ['Cash position (received less spent)', Math.round(cash)], ['Projected cost at completion', eac != null ? eac : '-'], ['Projected profit', proj != null ? Math.round(proj) : '-']]) + tips.map(t => `<p>• ${esc(t)}</p>`).join(''), {});
}
