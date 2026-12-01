-- Access matrix as a staff guide: who can do what in the app, the controls on top, the gaps and how
-- rights are given and removed. Admins and the Head of Operations only (it names control gaps).
insert into public.staff_guides (slug, title, audience, edition, body) values
('access-matrix', 'Access matrix', array['operations'], 'Edition 1, December 2026', $guide$## Roles and who holds them

Pesara has five roles. The app checks the role on every action, in the database itself, so a right missing here cannot be got by using a different screen.

| Role | Who | Phone | Notes |
| --- | --- | --- | --- |
| Owner | Sidney Essendi | 0722 210 711 | An admin on the owner list. Can override a control; every override is logged. |
| Admin (finance) | Jamila Sophia | 0704 770 221 | Approves orders, pays out, records money, payroll, settings. |
| Admin (finance) | Jamila Sophia, Airtel line | 0737 980 076 | A second admin sign-in for the same person. See Gaps. |
| Head of Operations | Vacant | | Runs the field team and reports; sees no money figures. |
| Field officer | Yusuf Mohammed (Hafsa) | 0708 532 672 | Signed in. |
| Field officer | Mary, Irene, Aisha, Amina A. | On the officer list | Rights start at first sign-in. |
| Member | Every registered client | | Own account, orders, agreements, payments only. |

## The matrix

Yes means the role can do it. Own means only for their own account. The owner has every admin right plus the overrides below. Ops is the Head of Operations.

| Action | Owner | Admin | Ops | Officer | Member |
| --- | --- | --- | --- | --- | --- |
| Register a member, invite, start a registration | Yes | Yes | Yes | Yes | - |
| Review a new member, set Passbook number | Yes | Yes | Yes | - | - |
| Make someone a field officer, or back to member | Yes | Yes | Yes | - | - |
| Make someone an admin or Head of Operations | Sidney | - | - | - | - |
| Switch joining between invite-only and open | Yes | Yes | - | - | - |
| Ask for stock, accept an offer, sign the agreement | Own | Own | Own | Own | Own |
| Enter an express order, accept it with the member | Yes | Yes | Yes | Yes | - |
| Prepare agreements, send the signing code | Yes | Yes | Yes | Yes | - |
| Add the wholesaler's receipt | Yes | Yes | Yes | Yes | - |
| Approve an order and set its price | Yes | Yes | - | - | - |
| Reject an order | Yes | Yes | - | - | - |
| Pay out for stock, confirm delivery | Yes | Yes | - | - | - |
| Write off an order | Yes | Yes | - | - | - |
| Send in a collection with M-Pesa codes | Yes | Yes | Yes | Yes | - |
| Record a collection for an officer | Yes | Yes | - | - | - |
| Confirm a collection or payment claim | Yes | Two from 10,000 | - | - | - |
| Report a payment made | Yes | Yes | Yes | Yes | Own |
| Record a fee or repayment, waive a fee | Yes | Yes | - | - | - |
| Record chama savings, ask for a withdrawal | Yes | Yes | Yes | Yes | - |
| Pay out savings | Yes | Not the asker | - | - | - |
| Pay facilitation, set its rules | Yes | Yes | - | - | - |
| Post to the books, payment settings | Yes | Yes | - | - | - |
| Late payments watchlist | Yes | Yes | Yes | Yes | - |
| Performance and month-by-month reports | Yes | Yes | No money | - | - |
| Business health, security self-check | Yes | Yes | - | - | - |
| Export reports | Yes | Yes | Yes | - | - |
| Log a complaint | Yes | Yes | Yes | Yes | Yes |
| Close a complaint (needs a note) | Yes | Yes | Yes | - | - |
| Staff guides | Yes | Yes | Yes | Yes | - |
| Ask for leave, own contract and payslips | Own | Own | Own | Own | - |
| Approve leave, staff records, targets, leavers | Yes | Yes | - | - | - |
| Prepare, approve and pay payroll | Yes | Yes | - | - | - |

Admins and the Head of Operations also hold every field officer right.

## Controls built into the app

- **Maker and checker.** Whoever records money cannot confirm it. Whoever asks for a savings withdrawal cannot pay it.
- **Two admins from KSh 10,000.** Collections, payment claims and receipts of KSh 10,000 or more need a second, different admin to confirm.
- **Not your own account.** Staff cannot approve, pay, waive or write off anything on their own member account or order.
- **Signed agreement before payout.** From 1 December 2026, stock is paid out only after the member signs with their SMS code.

The owner can step past these rules when needed. Each time, the app writes an owner override to the audit log, and the security self-check lists it for 24 hours.

## Gaps and fixes

| Gap | Fix |
| --- | --- |
| Jamila has two admin sign-ins, so she can give both approvals alone and approve her own order from the second line | Keep one admin sign-in; make the other a member or remove it |
| Only Sidney and Jamila can approve KSh 10,000+ | Add a second approver when the Head of Operations or another finance admin joins |
| Head of Operations is vacant | Set up the role as soon as the person is named |
| Sidney's profile has no name | Name it Sidney Essendi |
| Four officers have not signed in | They sign in once; their members move to them |

## Giving, changing and removing rights

1. **New field officer.** An admin adds their number to the officer list. Rights start at first sign-in. Staff record and contract the same week.
2. **New admin or Head of Operations.** Sidney asks for it in writing. The role is set in the database and the person gets the Head of Operations guide.
3. **Change of role.** Same as joining, for the new role. Old rights end the same day.
4. **Someone leaves.** On their last day: account suspended, sessions ended, number off the officer list, staff record closed, members moved to another officer.
5. **Lost or changed phone.** Suspend the old number first, then set up the new one.

**Monthly check.** On the 5th, with payroll, the owner reads this guide against the staff list and the security self-check. Any sign-in that no longer matches a person and a job is removed that day.
$guide$)
on conflict (slug) do update set title = excluded.title, audience = excluded.audience, edition = excluded.edition, body = excluded.body, updated_at = now();
