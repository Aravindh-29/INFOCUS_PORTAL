export async function markRequestOpened(targetType:string,targetId:string){
 try{const response=await fetch('/api/notifications',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'openedTarget',targetType,targetId})});if(response.ok)window.dispatchEvent(new Event('infocus-notifications-changed'));}catch{/* Keep the notification unread if the acknowledgement could not be saved. */}
}
