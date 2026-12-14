# Sinha Fisheries & Infrastructure — Admin aur Staff App Plan

Status: Future implementation ke liye saved proposal. Abhi implement nahi karna hai.

## Objective

Admin management aur farm par kaam karne walon ke liye alag apps banane hain.
Staff sirf feeding aur expenses ka data submit kare. Admin ko sabhi entries,
charts aur reports ek jagah dikhein. Multiple users ek saath safely kaam kar sakein.

## Recommended structure

```text
Staff App → Secure Backend → Central Database
                                  ↕
                              Admin App
                         Dashboard + Reports
```

- Existing application ko Admin App ke roop mein extend karna.
- Mobile-friendly Sinha Fisheries Staff App banana.
- Dono apps ka shared backend aur central PostgreSQL database rakhna.
- Alag interfaces ke saath backend aur database par bhi permissions enforce karna.
- Local storage ko shared operational data ka authoritative source nahi banana.

## Staff App

- Sign in aur sign out.
- Sirf apne assigned ponds dekhna.
- Feeding entry: pond, fish cycle, date, feed type aur quantity.
- Expense entry: pond/cycle ya farm-wide expense, date, category, amount,
  description aur optional bill/photo.
- Apni submitted entries aur approval status dekhna.
- Financial reports, user management aur doosre farms ka access nahi.
- Approved entries ko direct edit/delete karne ki permission nahi;
  correction ke liye request aur history rakhna.

## Admin App

- Sabhi assigned farms, ponds aur fish cycles ka overview.
- Feeding, stock, expenses, purchases, sales aur harvest records.
- Har entry ke saath worker ka naam, pond, date aur submission time.
- Expenses approve/reject karna; correction ka reason record karna.
- Staff invite karna, pond assign karna aur access revoke karna.
- Revenue, investment, profit/loss aur cycle-wise charts/reports.
- Feeding reports; reliable fish weight/growth data available hone par FCR.
- Report export aur pending expenses ka separate overview.

## Registration aur account flow

### Farm owner

1. Naam aur mobile/email verification.
2. Farm ka naam aur pata.
3. Ponds ki sankhya, naam/number, area aur farming details.
4. System farm ID aur owner user account create kare.
5. Owner staff ko invite kare aur ponds assign kare.

### Staff

1. Admin ke invitation se join kare.
2. Naam aur verified login details set kare.
3. Staff ID generate ho aur sirf assigned ponds ka access mile.

Example display IDs: `FARM-0001`, `STAFF-0007`, `POND-003`.
IDs pehchaan ke liye hain; IDs se akela login ya access authorize nahi hoga.
Public registration se koi apne aap admin role select nahi kar sakega.

## Proposed roles

| Role | Access |
| --- | --- |
| Platform owner | Agar multiple customer farms onboard hon, toh authorized platform management |
| Farm owner/admin | Apne farm ke staff, ponds, records, approvals aur reports |
| Staff | Assigned ponds ki feeding/expense entries aur apne submissions |

Multiple independent farm owners ka support future scope hai; implementation
se pehle confirm karna. Har farm ka data alag access boundary mein rakhna.

## Data submission aur reporting rules

- Feeding entry save hote hi admin dashboard par dikhe.
- Expense submit hote hi admin ko `Pending approval` status mein dikhe.
- Proposed rule: financial reports mein approved expenses count hon;
  pending/rejected expenses alag dikhein. Is rule ko implementation se pehle confirm karna.
- Entry ka creator, farm, pond/cycle, timestamps aur status store karna.
- Stock deduction aur feeding record ek database transaction mein save hon.
- Network retry ya double tap se duplicate entries prevent karna.
- Concurrent edits mein silently overwrite karne ke bajay conflict detect karna.
- Reports bhi wahi farm/pond access rules follow karein jo normal records par hain.

## Multiple simultaneous users aur reliability

- PostgreSQL transactions, suitable indexes aur connection pooling.
- Har submission alag record; poora shared dataset overwrite nahi karna.
- Version checks/locking jahan concurrent changes conflict kar sakte hain.
- Large lists mein pagination aur heavy exports/reports ke liye background jobs.
- Failed requests ka clear status aur safe retry.
- Monitoring, error tracking aur automated backups.
- Backups se restore karke recovery verify karna.
- Expected simultaneous users aur data volume ke against load testing.
- Capacity ko tests aur hosting resources ke basis par confirm karna;
  unlimited users ya zero-crash guarantee assume nahi karna.

## Security requirements

- Secure authentication, sign out, session expiry aur password/account recovery.
- Admin ke liye two-step verification.
- Har API request par role, farm membership aur pond assignment check.
- Default access deny; sirf explicitly allowed actions permit karna.
- Tenant/farm isolation ko database policies aur backend checks se enforce karna.
- HTTPS, input validation aur login/API rate limits.
- Passwords ke liye established authentication service ya secure password hashing.
- Privileged credentials aur database secrets frontend bundle mein expose nahi karna.
- Bills/photos ke liye private storage aur authorized access.
- Audit history: kisne, kab, kya change/approve/reject kiya.
- Access revoke hone par relevant sessions/permissions invalidate karna.
- Dependency updates, permission tests aur security review.
- 100% hack-proof guarantee nahi; layered controls aur ongoing maintenance chahiye.

## Suggested implementation phases

1. Existing login, local storage, data sync aur database/security setup audit karna.
2. Central schema, authentication, farm/pond membership aur permissions implement karna.
3. Owner onboarding, staff invitations aur pond assignment banana.
4. Staff App mein feeding aur expense submission implement karna.
5. Admin App mein synced entries, approval workflow aur audit history dikhana.
6. Reports/charts ko central approved data se connect karna.
7. Access-control, concurrent submission, duplicate prevention aur load tests karna.
8. Backup/restore verify karke deployment karna.

Existing data ko migrate karte waqt preserve karna aur record ownership/farm
mapping verify karna. Sirf UI ya login screen banane ko secure multi-user
implementation complete nahi maana jayega.

## Implementation shuru karne se pehle decisions

- Sirf Sinha Fisheries ke staff ya multiple independent customer farms bhi?
- Expected total users aur peak simultaneous users kitne hain?
- Login mobile OTP, email/password ya kisi aur verified method se?
- Expense approval mandatory hai ya auto-approval limit chahiye?
- Weak internet mein offline entry chahiye ya online-only first version?
- Staff submitted entry ko kitni der tak correct kar sakta hai?
- Hosting, authentication provider, storage aur backup budget.

Ye decisions pending hain. Is document ko save karna implementation ya deployment
ki approval nahi hai; user ne is work ko baad ke liye defer kiya hai.

## Reference guidance

- [OWASP: Access controls](https://devguide.owasp.org/en/04-design/02-web-app-checklist/07-access-controls/)
- [OWASP: Multi-tenant security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html)
- [PostgreSQL: Concurrency control](https://www.postgresql.org/docs/current/mvcc.html)
