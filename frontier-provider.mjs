// Uses Frontier's public anonymous booking requests. Cookies and form values stay
// in this process's memory. Denied requests are surfaced; challenges are not bypassed.
const BOOKING='https://booking.flyfrontier.com';
const SOURCE=BOOKING+'/Flight/Select';
const CODES=new Set(['ATL','BWI','CUN','DFW','DEN','FLL','RSW','IAH','LAS','LAX','MCO','MSY','PHL','PHX','SJU','TPA']);
let sessionPromise,sessionAt=0;
class AnonymousSession {
 constructor(){this.cookies=[];}
 saveCookies(response,url){
  for(const text of response.headers.getSetCookie()){
   const parts=text.split(';'),eq=parts[0].indexOf('=');if(eq<1)continue;
   const cookie={name:parts[0].slice(0,eq),value:parts[0].slice(eq+1),domain:url.hostname,path:'/',secure:false,expires:Infinity};
   for(const part of parts.slice(1)){const [raw,...value]=part.trim().split('='),name=raw.toLowerCase(),val=value.join('=');if(name==='domain')cookie.domain=val.replace(/^\./,'').toLowerCase();else if(name==='path')cookie.path=val||'/';else if(name==='secure')cookie.secure=true;else if(name==='max-age')cookie.expires=Date.now()+Number(val)*1000;else if(name==='expires'&&cookie.expires===Infinity)cookie.expires=Date.parse(val);}
   if(url.hostname!==cookie.domain&&!url.hostname.endsWith('.'+cookie.domain))continue;
   this.cookies=this.cookies.filter(c=>!(c.name===cookie.name&&c.domain===cookie.domain&&c.path===cookie.path));if(cookie.expires>Date.now())this.cookies.push(cookie);
  }
 }
 async request(address,options={}){
  let url=new URL(address),method=options.method||'GET',body=options.body;
  for(let redirects=0;redirects<7;redirects++){
   if(!['www.flyfrontier.com','booking.flyfrontier.com'].includes(url.hostname))throw new Error('Frontier sent an unexpected search redirect.');
   const cookies=this.cookies.filter(c=>c.expires>Date.now()&&(url.hostname===c.domain||url.hostname.endsWith('.'+c.domain))&&url.pathname.startsWith(c.path)&&(!c.secure||url.protocol==='https:')).map(c=>c.name+'='+c.value).join('; ');
   const headers={Accept:'text/html,application/json',...options.headers};if(cookies)headers.Cookie=cookies;
   let response;try{response=await fetch(url,{method,body,headers,redirect:'manual',signal:AbortSignal.timeout(30000)});}catch{throw new Error('Frontier could not be reached. Your saved results were kept.');}
   this.saveCookies(response,url);
   if([301,302,303,307,308].includes(response.status)){const location=response.headers.get('location');if(!location)throw new Error('Frontier returned an incomplete redirect.');await response.body?.cancel();url=new URL(location,url);if(response.status===303||([301,302].includes(response.status)&&method==='POST')){method='GET';body=undefined;}continue;}
   const text=await response.text(),blocked=url.pathname==='/Flight/Redirect'||/captcha-delivery\.com|<title>[^<]*(?:Access Denied|Robot|Captcha)/i.test(text);
   if(!response.ok){const error=new Error(`Frontier returned HTTP ${response.status}. Your saved results were kept.`);error.upstreamStatus=response.status;error.blocked=blocked;throw error;}
   if(blocked){const error=new Error('Frontier did not allow this search. Try the official Frontier search; your saved results were kept.');error.blocked=true;throw error;}
   return {text,url:url.href,contentType:response.headers.get('content-type')||''};
  }
  throw new Error('Frontier redirected too many times. Your saved results were kept.');
 }
}
async function session(){
 if(sessionPromise&&Date.now()-sessionAt<10*60*1000)return sessionPromise;
 sessionAt=Date.now();sessionPromise=(async()=>{const value=new AnonymousSession();await value.request('https://www.flyfrontier.com/');return value;})().catch(error=>{sessionPromise=null;throw error;});return sessionPromise;
}
function route(code,direction){if(!CODES.has(code)||!['out','back'].includes(direction))throw new Error('Choose a supported ORD route.');return direction==='out'?{from:'ORD',to:code}:{from:code,to:'ORD'};}
function dateValid(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(value+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
function humanDate(value){if(!dateValid(value))throw new Error('Choose a valid flight date.');const [year,month,day]=value.split('-');return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(month)-1]+' '+Number(day)+', '+year;}
function jsonObject(text,name){
 const marker='nca.createObject("'+name+'",',at=text.indexOf(marker);if(at<0)return null;
 let start=at+marker.length;while(/\s/.test(text[start]||''))start++;
 if(text[start]!=='{')throw new Error('Frontier changed its public search format.');
 let depth=0,string=false,escaped=false;
 for(let i=start;i<text.length;i++){const ch=text[i];if(string){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')string=false;}else if(ch==='"')string=true;else if(ch==='{')depth++;else if(ch==='}'&&--depth===0){try{return JSON.parse(text.slice(start,i+1));}catch{throw new Error('Frontier returned unreadable search data.');}}}
 throw new Error('Frontier returned incomplete search data.');
}
async function searchPage(code,direction,date,calendar=false){
 const {from,to}=route(code,direction),query=new URLSearchParams({o1:from,d1:to,dd1:humanDate(date),ADT:'1',mon:'true',ftype:'GW',promo:''});if(calendar)query.set('c','true');
 const connection=await session(),response=await connection.request(BOOKING+'/Flight/InternalSelect?'+query);
 const config=calendar?jsonObject(response.text,'flightSelectCalendarPopulateTemplates'):(jsonObject(response.text,'flightSelectPopulateAnonymousTemplate')||jsonObject(response.text,'flightSelectPopulateTemplate'));
 const data=config?.flightData;if(!data||data.originOne!==from||data.destinationOne!==to||data.departureDateOne?.slice(0,10)!==date)throw new Error('Frontier returned a different route or date. Your saved results were kept.');
 if(data.fareTypeBy!=='GW')throw new Error('Frontier did not select GoWild fares. Your saved results were kept.');
 return {connection,config,data,html:response.text};
}
function fareDisplay(value){const amount=Number(value);return value!==null&&value!==undefined&&value!==''&&Number.isFinite(amount)&&amount>=0?'$'+amount.toFixed(2):null;}
export function parseTrip(row,code,direction,date,checked){
 const {from,to}=route(code,direction);if(row.stopCount!==0||!Array.isArray(row.legs)||row.legs.length!==1)return null;
 const leg=row.legs[0];if(leg.carrierCode!=='F9'||leg.departureStation!==from||leg.arrivalStation!==to)return null;
 const depart=String(leg.departureDate||''),arrive=String(leg.arrivalDate||'');if(depart.slice(0,10)!==date)return null;
 const departure=depart.match(/[ T](\d{2}:\d{2})/)?.[1],arrival=arrive.match(/[ T](\d{2}:\d{2})/)?.[1];if(!departure||!arrival)throw new Error('Frontier returned an incomplete flight time.');
 const arrivalDay=Math.round((Date.parse(arrive.slice(0,10)+'T12:00:00Z')-Date.parse(date+'T12:00:00Z'))/86400000);if(![0,1,2].includes(arrivalDay))throw new Error('Frontier returned an unexpected arrival date.');
 const number=String(leg.flightNumber||'');if(!/^\d{1,5}$/.test(number))throw new Error('Frontier returned an invalid flight number.');
 const priceDisplay=row.isGoWildFareEnabled===true&&typeof row.goWildFareKey==='string'&&row.goWildFareKey.includes('~GW~')?fareDisplay(row.goWildFare):null;
 return {code,direction,date,flight:'F9'+number,departure,arrival,arrivalDay,priceDisplay,regularPriceDisplay:fareDisplay(row.standardFare),available:priceDisplay!==null,nonstop:true,checked,source:SOURCE};
}
export async function availabilityCheck(){const value=await session(),response=await value.request(BOOKING+'/Resource/GetMarkets');let data;try{data=JSON.parse(response.text);}catch{throw new Error('Frontier’s public search is unavailable.');}if(!Array.isArray(data.markets))throw new Error('Frontier’s public search format changed.');return true;}
export async function fetchFlightDay(code,direction,date){
 const {data}=await searchPage(code,direction,date),{from,to}=route(code,direction);if(!Array.isArray(data.journeys))throw new Error('Frontier returned an invalid flight list.');
 const journey=data.journeys.find(row=>row.departureStation===from&&row.arrivalStation===to&&row.departureDate?.slice(0,10)===date);if((!journey&&data.journeys.length)||journey&&journey.flights!==null&&!Array.isArray(journey.flights))throw new Error('Frontier’s flight response format changed.');
 const checked=new Date().toISOString(),flights=(journey?.flights||[]).map(row=>parseTrip(row,code,direction,date,checked)).filter(Boolean).sort((a,b)=>a.departure.localeCompare(b.departure));
 return {code,direction,date,checked,source:SOURCE,flights};
}
export async function fetchCalendarWindow(code,direction,begin,end){
 if(!dateValid(begin)||!dateValid(end)||begin>end||begin.slice(0,7)!==end.slice(0,7))throw new Error('Choose a calendar window within one month.');
 const {connection,config,data,html}=await searchPage(code,direction,begin,true);if(config.lowFareAvailabilityUrl!=='/Flight/GetLowFareCalendarAvailability')throw new Error('Frontier’s calendar address changed.');
 const token=html.match(/<input\b[^>]*name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1];if(!token)throw new Error('Frontier’s public calendar form changed.');
 const response=await connection.request(BOOKING+config.lowFareAvailabilityUrl,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json','X-Requested-With':'XMLHttpRequest'},body:new URLSearchParams({jsonString:JSON.stringify(data),__RequestVerificationToken:token}).toString()});
 let result;try{result=JSON.parse(response.text);}catch{throw new Error('Frontier returned unreadable calendar data.');}if(result.success!==true||!Array.isArray(result.calendarSections))throw new Error('Frontier could not load this calendar.');
 const {from,to}=route(code,direction),section=result.calendarSections.find(row=>row.departingStation===from&&row.arrivalStation===to);if(!section||!Array.isArray(section.weeks)||section.isMilesBooking)throw new Error('Frontier returned a different calendar.');
 return section.weeks.flatMap(week=>week.days||[]).filter(day=>!day.isEmpty&&day.dateFormatted>=begin&&day.dateFormatted<=end).map(day=>{const shown=String(day.amountString||'').replace(/[$,\s]/g,'');const available=day.isUnavailable===false&&Number(day.amount)>=0&&/^\d{1,5}(\.\d{1,2})?$/.test(shown);return {date:day.dateFormatted,priceDisplay:available?'$'+shown:null,available};});
}
export function daysInMonth(month,today){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!dateValid(today))throw new Error('Choose a valid calendar month.');const begin=new Date(month+'-01T12:00:00Z'),end=new Date(begin);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);const days=[];for(const day=new Date(begin);day<=end;day.setUTCDate(day.getUTCDate()+1)){const value=day.toISOString().slice(0,10);if(value>=today)days.push(value);}return days;}
