import type {Metadata} from 'next';
import './globals.css';
import './workspace.css';
export const metadata:Metadata={title:'INFOCUS | Company portal',description:'Your people, projects and time, connected.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en" className="workspace"><body>{children}</body></html>}
