import type {Credentials} from './entra-settings.ts';
export class MailError extends Error {retryable:boolean;uncertain:boolean;delay:number;constructor(message:string,retryable=false,uncertain=false,delay=300){super(message);this.retryable=retryable;this.uncertain=uncertain;this.delay=delay}}
export async function sendGraphMail(config:Credentials,sender:string,recipient:string,subject:string,body:string,request:typeof fetch=fetch,contentType:'Text'|'HTML'='Text'){
 let tokenResponse:Response;
 try{tokenResponse=await request('https://login.microsoftonline.com/'+config.tenant+'/oauth2/v2.0/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),body:new URLSearchParams({grant_type:'client_credentials',client_id:config.client,client_secret:config.secret,scope:'https://graph.microsoft.com/.default'})});}
 catch{throw new MailError('Could not obtain a Microsoft access token.',true)}
 if(!tokenResponse.ok)throw new MailError('Microsoft token request failed ('+tokenResponse.status+'). Check the saved Azure credentials.',tokenResponse.status===429||tokenResponse.status>=500);
 let token;
 try{token=await tokenResponse.json()}catch{throw new MailError('Could not read the Microsoft access token response.',true)}
 if(typeof token?.access_token!=='string'||!token.access_token)throw new MailError('Microsoft returned no access token.');
 let response:Response;
 try{response=await request('https://graph.microsoft.com/v1.0/users/'+encodeURIComponent(sender)+'/sendMail',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},body:JSON.stringify({message:{subject:'INFOCUS · '+subject,body:{contentType,content:body},toRecipients:[{emailAddress:{address:recipient}}]},saveToSentItems:true})});}
 catch{throw new MailError('Delivery outcome is unknown after a network interruption. Check Sent Items before retrying.',false,true)}
 if(response.status===202)return;
 if(response.status===429)throw new MailError('Microsoft throttled sending. Delivery will retry.',true,false,Math.min(86400,Math.max(60,Number(response.headers.get('retry-after'))||300)));
 if(response.status>=500)throw new MailError('Microsoft returned '+response.status+'. Check Sent Items before retrying.',false,true);
 throw new MailError('Microsoft rejected mail ('+response.status+'). Check Mail.Send application consent, mailbox access and the sender address.');
}
