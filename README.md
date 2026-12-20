# LifeLink Grid

LifeLink Grid is a local-first React and Express application for blood inventory, donor coordination, hospital transfers, emergency request logging, and green-corridor simulations. PostgreSQL is the shared source of truth; changes made in one browser tab are broadcast to the others. Role-based accounts protect the admin, hospital, and donor workspaces. External SMS/WhatsApp integrations are not configured.

## Run locally (Windows PowerShell)

Requirements: Node.js 22.18+ and PostgreSQL installed and running locally. Docker is not used.

```powershell
cd "D:\path\to\Axriga_LifeLineGrid"
npm install
Copy-Item .env.example .env
npm run dev
```

Create the local role and database once using PostgreSQL's SQL Shell (`psql`) as the `postgres` user:

```sql
CREATE ROLE lifelink LOGIN PASSWORD 'lifelink-local-dev';
CREATE DATABASE lifelink_grid OWNER lifelink;
```

Open `http://127.0.0.1:8080`. The API applies database migrations and imports the sample data on startup. The example connection URL targets `127.0.0.1:5432`; if your PostgreSQL username, password, or port differs, update `DATABASE_URL` in the ignored `.env` file to match.

## Accounts and roles

On the first launch, open `http://127.0.0.1:8080/auth` and create the initial administrator account. Once it exists, public administrator registration is disabled. Sign in as the administrator to access the central dashboard and system pages.

Use **Sign up** to create a Hospital account for NRP, FIMS, or Abirami Hospital, or a Donor account linked to an existing verified demo donor ID (for example `STU-0001`). A hospital account is restricted to that hospital's inventory and transfer requests. A donor account sees only its linked donor profile and alerts and can accept or decline its own requests. The server enforces these restrictions; navigation visibility is not the security boundary.

### Open a role-based workspace

Go to `/auth`, choose the account role, and sign in with the credentials created for that account. The navigation menu shows the pages available to the signed-in role:

- **Admin:** create the first administrator on the initial launch, then sign in to access the dashboard and system pages.
- **Hospital:** sign up for NRP, FIMS, or Abirami Hospital. Sign in to open that hospital's portal, Emergency page, and donor register.
- **College:** sign up with the college name and district. Sign in with the college account name and password to access Blood Request, Donar Student, and Older History.
- **Student:** sign up with the student and college details. Use the generated student ID and password to sign in and open Blood Required or Blood Passport.
- **Donor:** link the account to a registered donor ID. Sign in with that donor ID and password to open Donor Inbox or Blood Passport.

Passwords belong to individual accounts. Create them through sign-up or share them privately; do not commit password lists or credentials to this repository.

Community donors can register at `/register-donor`. They select a hospital roster, submit a government, college, or work proof ID, and receive a sequential `Comn_donar_01`-style ID. The selected hospital must verify the proof before alerts are enabled. Hospital staff can register people attending that hospital from `/hospital/<hospital-id>/donor-register`; those registrations receive sequential `Hos_donar_0001`-style IDs.

Each browser tab stores its bearer session in that tab's `sessionStorage`, so separate tabs can sign in as different roles on the same laptop. Sessions expire after 12 hours. This is local-demo authentication; do not expose the app publicly or use it for real patient care.

## Demo workflows

- **Health Command Center:** review inventory, shortages, activity, and donor alerts.
- **Hospital Network:** dispatch requests to nearby providers; each response window is five minutes and escalation runs on the API server.
- **Hospital portals:** sign in with a hospital account to access only its own portal. Admin nearby-hospital requests appear in the in-app inbox for eligible hospitals in the active radius; hospital responses update the shared admin queue. Requests, responses, ETAs, and confirmed inventory transfers are shared through PostgreSQL.
- **Hospital donor register:** hospital staff add donors for that hospital, review pending community registrations, and verify proof IDs.
- **Community donor registration:** self-registration creates a pending donor account and a sequential `Comn_donar_` ID. Alert eligibility begins only after hospital verification.
- **Registered College:** admins can review the five demo college STU-donor rosters and record requests for more registrations.
- **Donor Request / Donor Inbox:** alert eligible donors by radius, respond from the linked donor account, and track responses across tabs.
- **Emergency / Green Corridor:** emergency records and corridor start time persist on the backend; simulations continue across navigation and can be replayed.
- **Live Map, Blood Passport, and Gamification:** read the shared directory, sample inventory, donor, and college data.

Donor alerts are delivered to the in-app demo inbox only. No real donor notifications, medical decisions, blood transport, or traffic-signal controls are performed.

Sample records are stored in `project-datas/`; the app seeds them into PostgreSQL without replacing existing inventory values. The hospital directory attribution and sample-data caveats are documented alongside those data files.

## Build and checks

```powershell
npm run build
npm run lint
```


**Roles and Password to Access : **

Admin	Admin → Sign In → Email	axriga_admina@gmail.com	Axriga_admina@2026
NRP Hospital	Hospital → Sign In → Email	nrp_nrp@gmail.com	nrp_nrp@2026
FIMS Hospital	Hospital → Sign In → Email	fims_fims@gmail.com	fims_fims@2026
Abirami Hospital	Hospital → Sign In → Email	abirami_abirami@gmail.com	abirami_abirami@2026
Rathinam College	College → Sign In → College account name	Rathinam Admin	Rathinam@2026
Karpagam College	College → Sign In → College account name	Karpagam Admin	Karpagam@2026
Hindusthan College	College → Sign In → College account name	Hindusthan Admin	Hindusthan@2026
SNS College	College → Sign In → College account name	SNS Admin	SNSCollege@2026
Christ King College	College → Sign In → College account name	Christ King Admin	ChristKing@2026
Student	Student → Sign In → Student ID	STU-1001	Student@2026
Demo Donor	Donor/Common Donar sign-in → Donor ID	STU-0001	Student@2026
Community/Common Donor	Donor/Common Donar sign-in → Registered donor ID	Comn_donar_01	Akshay Kumar@2026
Ambulance Driver	Ambulance Driver → Sign In → Email	ambulance_driver@lifelink.local	RolePass@2026
Traffic Officer	Traffic Officer → Sign In → Email	traffic_officer@lifelink.local	RolePass@2026



