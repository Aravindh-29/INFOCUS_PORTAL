'use client';

import {useState} from 'react';
import {Modal} from './ui';

const topics = ['Directory sync', 'Microsoft SSO', 'Public domain', 'Help & fixes'] as const;

export default function AzureSetupGuide({redirect, initialTopic, close}:{redirect?:string;initialTopic:'sync'|'sso';close:()=>void}) {
 const [topic,setTopic] = useState(initialTopic === 'sso' ? 1 : 0);
 return <Modal title="Azure setup guide" close={close}>
  <div className="azure-setup-guide">
   <p>On a fresh server, create the setup Admin with <code>npm run db:bootstrap</code> after database migration. Supply <code>BOOTSTRAP_ADMIN_PASSWORD</code> when running that command and set <code>AUTH_MODE=bootstrap</code> in the server environment. Sign in with username <b>Admin</b> and the password you supplied.</p><p>Set up Directory sync first, then Microsoft SSO. Use the same app registration for both.</p>
   <nav className="azure-tabs" aria-label="Setup guide topics">
    {topics.map((name,index)=><button key={name} type="button" aria-pressed={topic===index} onClick={()=>setTopic(index)}>{name}</button>)}
   </nav>
   <section aria-label={topics[topic]}>
    {topic===0&&<>
     <h3>1. Directory sync — bring your employees into INFOCUS</h3>
     <p>You need an Entra administrator who can register an application and grant Microsoft Graph application permission.</p>
     <ol>
      <li><strong>Open Microsoft Entra.</strong><p>Sign in at <a href="https://entra.microsoft.com/" target="_blank" rel="noopener noreferrer">Microsoft Entra admin center</a>. Select the directory that contains your employees.</p></li>
      <li><strong>Register the application.</strong><p>Open <b>App registrations → New registration</b>. Name it <b>INFOCUS Company Portal</b>. Choose <b>Single tenant only</b> (accounts in this organization only). Under Redirect URI, choose <b>Web</b> and paste the address below. Click <b>Register</b>. If you already created this app, open it and continue.</p><code className="azure-guide-value">{redirect || 'Copy the Web redirect URI from the Azure integration page.'}</code></li>
      <li><strong>Copy the two IDs.</strong><p>On the app’s <b>Overview</b> page, copy <b>Directory (tenant) ID</b> and <b>Application (client) ID</b>. In INFOCUS, open <b>Administration → Azure integration → Directory sync</b> and paste each ID into its matching field.</p></li>
      <li><strong>Create the secret.</strong><p>In the app registration, open <b>Certificates &amp; secrets → Client secrets → New client secret</b>. Enter <b>INFOCUS portal connection</b> as the description, choose an expiry period, and click <b>Add</b>. Copy the <b>Value</b> immediately into INFOCUS <b>Client secret value</b>. Do not copy the Secret ID. You cannot view the value again after leaving the Azure page.</p></li>
      <li><strong>Allow automatic user sync.</strong><p>Open <b>API permissions → Add a permission → Microsoft Graph → Application permissions</b>. Search for <code>User.Read.All</code>, select it, and click <b>Add permissions</b>. Click <b>Grant admin consent</b> for your directory and confirm.</p><div className="azure-guide-note">Check the permission row: <b>User.Read.All</b> · Type: <b>Application</b> · Status: <b>Granted</b>. A Delegated permission does not allow this background sync.</div></li>
      <li><strong>Save and check the result.</strong><p>Return to INFOCUS and click <b>Save connection and sync</b>. Wait for <b>Succeeded</b> and a member count. The saved secret appears as dots; you do not need to paste it for every sync. Use <b>Sync now</b> to run again.</p></li>
      <li><strong>Activate your employees.</strong><p>Open <b>Administration → Users &amp; access</b>. New synced users start as <b>Inactive</b>, with the <b>Employee</b> role and hierarchy <b>Not defined</b>. Use <b>View / Edit</b> to activate each user and assign their roles. Use <b>Define hierarchy</b> to select their Manager and HR Manager, then save.</p></li>
     </ol>
     <div className="azure-guide-success"><b>Ready:</b> enabled directory members are checked every five minutes while the portal server is running. The page shows the next run, a countdown, and a spinning icon during sync. Keep the server running even when your browser is closed.</div>
     <p>INFOCUS administrators manage roles and approval hierarchies here. No Entra app roles or role groups are needed for this setup.</p>
    </>}
    {topic===1&&<>
     <h3>2. Microsoft SSO — sign in with your work account</h3>
     <p>Complete Directory sync first. SSO uses the same saved tenant ID, client ID, and client secret.</p>
     <ol>
      <li><strong>Set the return address in Azure.</strong><p>Open <b>App registrations → INFOCUS Company Portal → Authentication</b>. Under the <b>Web</b> platform, add the exact redirect URI below and save. If Web is missing, select <b>Add a platform → Web</b>.</p><code className="azure-guide-value">{redirect || 'Copy the Web redirect URI from the Microsoft SSO tab.'}</code><p>This is where Microsoft sends the user after sign-in. The protocol, domain, port, and path must match.</p></li>
      <li><strong>Allow portal-managed access.</strong><p>Open <b>Enterprise applications → INFOCUS Company Portal → Properties</b>. Set <b>Assignment required?</b> to <b>No</b> and save. INFOCUS will still require the employee to be synced and active before allowing access.</p></li>
      <li><strong>Prepare a test administrator.</strong><p>In INFOCUS <b>Users &amp; access</b>, find a synced Microsoft user. Open <b>View / Edit</b>, set their status to <b>Active</b>, select <b>Admin</b>, and save. Set their hierarchy separately for leave approvals.</p></li>
      <li><strong>Test Microsoft sign-in.</strong><p>Open <b>Azure integration → Microsoft SSO</b> and click <b>Test Microsoft sign-in</b>. A new tab opens. Choose the test user’s work account, enter their Microsoft password, and complete any Microsoft verification. Confirm that INFOCUS opens with that user’s name and Admin access. Keep your existing admin tab open while testing.</p></li>
      <li><strong>Turn on Microsoft login.</strong><p>After the test succeeds, enable <b>Use Microsoft SSO as the login entry point</b>. All local accounts, including the setup Admin, lose local login access and existing local sessions are ended. Continue with your tested Microsoft Admin account. Open the portal’s <code>/login</code> page in a private browser window and verify Microsoft sign-in again.</p></li>
      <li><strong>Onboard the remaining users.</strong><p>Activate each synced employee and assign their roles in INFOCUS. Employees use their Microsoft work account password. No separate INFOCUS password is needed for SSO.</p></li>
     </ol>
     <div className="azure-guide-success"><b>Ready:</b> Microsoft verifies the account; INFOCUS controls the user’s active status, roles, and approval hierarchy. Local password login is disabled while the SSO login switch is on.</div>
    </>}
    {topic===2&&<>
     <h3>3. Use your Linux server and public domain</h3>
     <p>For a portal hosted at <b>https://infocuscs.com</b>, follow these steps on the deployed application.</p>
     <ol>
      <li><strong>Connect the domain.</strong><p>Point the domain’s DNS A record to your Linux server’s public IP. Configure your web server or reverse proxy to serve the portal over HTTPS with a valid certificate and forward requests to the portal on port 3200.</p></li>
      <li><strong>Set the portal address.</strong><p>In the deployed portal folder, set this value in <code>.env.local</code> (or the environment used by your service):</p><code className="azure-guide-value">APP_URL=https://infocuscs.com</code><p>Restart the portal service so it reads the new value. Open the public site and check that Azure integration shows the callback below.</p></li>
      <li><strong>Add the production callback.</strong><p>In Azure <b>App registrations → INFOCUS Company Portal → Authentication → Web</b>, add this URI and save:</p><code className="azure-guide-value">https://infocuscs.com/auth/callback</code><p>You can keep <code>http://localhost:3200/auth/callback</code> as another Web redirect URI while you still test locally. Use the same domain when opening the live portal; <code>www.infocuscs.com</code> is a different address.</p></li>
      <li><strong>Connect the deployed portal.</strong><p>Check Directory sync on the Linux deployment. If no connection is saved there, enter the tenant ID, client ID, and a valid secret value, then save and sync. Confirm the intended Microsoft administrator is synced, active, and has the Admin role.</p></li>
      <li><strong>Test from the public site.</strong><p>Open <b>https://infocuscs.com</b>, go to the Microsoft SSO tab, and test sign-in. Microsoft should return you to this domain. Once it works, enable the SSO login entry point on this deployment.</p></li>
     </ol>
     <div className="azure-guide-note">The callback is the full address ending in <code>/auth/callback</code>. Do not enter only the homepage or the server’s public IP.</div>
    </>}
    {topic===3&&<>
     <h3>Help &amp; common fixes</h3>
     <dl className="azure-guide-fixes">
      <dt>Sync failed with Microsoft Graph 403</dt><dd>Check API permissions. You need <b>User.Read.All → Application → Granted</b>. A green check on a Delegated row is not enough. Add the Application permission, grant admin consent, allow a few minutes for it to apply, and click <b>Sync now</b>.</dd>
      <dt>Invalid or expired client secret</dt><dd>Create a new client secret in the same app registration. Copy its <b>Value</b>, paste it into Directory sync, and click <b>Save connection and sync</b>. The saved connection is also used by SSO. Replace the secret before its expiry date.</dd>
      <dt>Redirect URI mismatch / AADSTS50011</dt><dd>Copy the exact Web redirect URI shown in INFOCUS into the app registration’s Authentication → Web settings. Check HTTP versus HTTPS, domain, port, and <code>/auth/callback</code>. On Linux, check <code>APP_URL</code> and restart the service after changing it.</dd>
      <dt>Microsoft sign-in works, but INFOCUS denies access</dt><dd>Run Directory sync. In Users &amp; access, confirm that the same Microsoft account exists and is Active. Assign its required INFOCUS roles and retry sign-in. New synced users are inactive until an administrator activates them.</dd>
      <dt>Microsoft says the user is not assigned to the application</dt><dd>Check Enterprise applications → INFOCUS Company Portal → Properties. For this portal-managed setup, set <b>Assignment required?</b> to <b>No</b> and save.</dd>
      <dt>A user is missing after sync</dt><dd>Check that the user belongs to the configured directory, is enabled, and has Member user type. This sync imports enabled members. Check the last run result, then run <b>Sync now</b>.</dd>
      <dt>The next run is not happening</dt><dd>The portal server must stay running and have internet access to Microsoft. Check the last run message and try Sync now. Closing the browser does not stop server sync.</dd>
     </dl>
     <p>Microsoft references: <a href="https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app" target="_blank" rel="noopener noreferrer">App registration</a> · <a href="https://learn.microsoft.com/en-us/graph/auth-v2-service" target="_blank" rel="noopener noreferrer">Background application access</a>.</p>
    </>}
   </section>
   <footer className="azure-guide-footer">
    {topic>0&&<button type="button" className="secondary" onClick={()=>setTopic(topic-1)}>Previous</button>}
    {topic<topics.length-1&&<button type="button" className="primary" onClick={()=>setTopic(topic+1)}>Next: {topics[topic+1]}</button>}
    <button type="button" className="secondary" onClick={close}>Back to settings</button>
   </footer>
  </div>
 </Modal>;
}
