/** Only a plain HTTPS server base can be shared as a browser entry point.
 * Never encode account secrets or an auth token in a QR. */
export function webRemoteAddress(base:string):string|null {
  try {
    const url=new URL(base);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null;
    url.pathname=url.pathname.replace(/\/+$/,'')+'/web/';
    return url.href;
  }catch{return null;}
}
