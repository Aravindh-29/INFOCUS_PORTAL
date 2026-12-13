import {redirect} from 'next/navigation';
import {currentActor} from '../../server/auth';
import {pool} from '../../server/db';
import ChangePassword from '../../components/portal/ChangePassword';
export const dynamic='force-dynamic';
export default async function Page(){
 const actor=await currentActor();if(!actor)redirect('/login');
 const credential=await pool.query('SELECT 1 FROM local_credentials WHERE employee_id=$1',[actor.id]);
 if(!credential.rowCount)redirect('/');
 return <ChangePassword required={actor.password_change_required}/>;
}
