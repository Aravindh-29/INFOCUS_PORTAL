'use client';
import {useEffect} from 'react';
import {createSessionFetch} from './auth-client';

/** One policy for every protected API used by the portal, including lazy views,
 * downloads and mutations. It never replays a request or intercepts Microsoft
 * traffic. Cleanup avoids stacking handlers during development or remounts. */
export default function SessionGuard(){
 useEffect(()=>{
  const original=window.fetch;
  const guarded=createSessionFetch(original.bind(window),window.location.origin);
  window.fetch=guarded;
  return ()=>{if(window.fetch===guarded)window.fetch=original;};
 },[]);
 return null;
}
