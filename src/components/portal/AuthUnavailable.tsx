import './login.css';
export default function AuthUnavailable({retry='/'}:{retry?:string}){
 return <main className="login-shell"><section className="login-story"><div className="brand">INFOCUS<span>Consulting Services</span></div><h1>We could not verify your account.</h1><p>Your existing session has not been signed out.</p></section><section className="login-card panel"><h2>Please try again shortly</h2><p role="alert">Microsoft account verification is temporarily unavailable. If this continues, ask your administrator to check the Azure connection and directory permissions.</p><a className="microsoft-sign-in" href={retry}>Try again</a></section></main>;
}
