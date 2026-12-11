import http from 'k6/http';
import {check,sleep} from 'k6';
import {SharedArray} from 'k6/data';
import {Trend,Rate} from 'k6/metrics';
const base=__ENV.API_URL;
if(!base||!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(base)||__ENV.DISPOSABLE_TEST!=='yes')throw Error('Explicit disposable localhost API_URL required.');
const users=new SharedArray('report actors',()=>JSON.parse(open(__ENV.REPORT_USERS_FILE)));
if(users.length!==36)throw Error('Exactly 30 students, 5 supervisors and 1 workshop manager required.');
const readTime=new Trend('report_read_duration',true),loginTime=new Trend('report_login_duration',true),correct=new Rate('report_expected_response');
export const options={scenarios:{reports:{executor:'constant-vus',vus:36,duration:__ENV.REPORT_LOAD_DURATION||'45s',gracefulStop:'15s'}},thresholds:{checks:['rate==1'],report_expected_response:['rate==1'],report_read_duration:['p(95)<1500'],report_login_duration:['p(95)<6000']}};
let token;
export default function(){
 const user=users[(__VU-1)%users.length];
 if(!token){const response=http.post(base+'/auth/login',JSON.stringify({role:user.role,identifier:user.identifier,password:user.password}),{headers:{'Content-Type':'application/json'},tags:{operation:'login'}});loginTime.add(response.timings.duration);const ok=check(response,{'login succeeds':r=>r.status===201});correct.add(ok);if(!ok)return;token=response.json('accessToken');}
 const headers={Authorization:'Bearer '+token};
 for(const suffix of ['/weekly-reports','/report-workspaces/FINAL','/report-workspaces/PRESENTATION']){
  const response=http.get(base+'/projects/'+user.projectId+suffix,{headers,tags:{operation:'report_read'},responseCallback:http.expectedStatuses(user.role==='WORKSHOP_MANAGER'?403:200)});
  readTime.add(response.timings.duration);
  const expected=user.role==='WORKSHOP_MANAGER'?403:200;
  correct.add(check(response,{'scoped report response':r=>r.status===expected}));
 }
 sleep(2);
}
