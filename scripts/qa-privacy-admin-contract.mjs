// Closed ADMIN metadata only. Parsing never grants FD/process/socket/browser ownership or Native admission.
import { types } from 'node:util';
import { projectPrivacyApplicationDiagnostic } from './qa-business-browser-child.mjs';
const fail=()=>{throw new Error('PRIVACY_ADMIN_MESSAGE');};
const need=value=>{if(!value)fail();};
function data(value,keys){need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);need(names.length===keys.length&&names.every(key=>keys.includes(key)));const copy=Object.create(null);
  for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d);copy[key]=d.value;}return copy;}
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const run=value=>typeof value==='string'&&/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const integer=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
const core=['STOPPED','HTTP','STATUS','BROKER','REGISTRATION','DENIAL','MAIL','LINK','INVALID','DETACH','RESPONSE','FORM','SUBMIT','NAVIGATION','DOM','CREATION'].map(c=>'ADMIN_AUTH_MAIL_'+c);
const ownerCodes=['OK',...['ADMISSION','STOPPED','CLOSE','SOURCE','ARTIFACTS','FILES','FAILED','CLOSE_TIMEOUT'].map(c=>'PRIVACY_ADMIN_OWNER_'+c),...core];
const setupCodes=['OK',...['STOPPED','CLOSE','BOOTSTRAP','FAILED'].map(c=>'PRIVACY_ADMIN_SETUP_'+c),...['ADMISSION','SOURCE','CLOSE'].map(c=>'PRIVACY_ADMIN_ENTRY_'+c)];
const stages=['BOOTSTRAP','APP_CREATE','APP_READY','STANDBY','BOOTSTRAP_SEND','PEER','CHANNEL_CREATE','CHANNEL_READY','AUTH_SESSION','APP_BUILD',
  'INDEX_PROBE','INDEX_CHECK','OWNER_CREATE','OWNER_READY','OWNER_JOIN','OWNER_CHECK','APP_CLOSE',
  'APP_CLOSE_GATE','APP_CLOSE_REQUEST','APP_CLOSE_JOIN','APP_CLOSE_POST_GATE','CHANNEL_END','COMPLETE','ORIGINALS_CHECK','CLOSE'];
function counts(value){if(value===null)return null;const c=data(value,['browser','options','responses','functional','assertions','auxiliary']);
  need(integer(c.browser,100)&&integer(c.options,100)&&integer(c.responses,200)&&integer(c.functional,9)&&integer(c.assertions,7)&&c.auxiliary===null);return Object.freeze(c);}
const nominalCounts=c=>c&&c.functional===9&&c.assertions===7&&c.browser>=9&&c.responses>=9;
function progress(value){const s=data(value,['schema','state','actions','registrations','phase','busy','c3']);
  need(s.schema===1&&['OPEN','OBSERVED','STOPPED','INVALID'].includes(s.state)&&integer(s.actions,9)&&integer(s.registrations,9)
    &&['INPUTS','TOKENS'].includes(s.phase)&&typeof s.busy==='boolean'&&s.c3==='INCOMPLETE');return Object.freeze(s);}
export function privacyAdminBootstrap(value,expected,...extra){need(extra.length===0);
  const e=data(expected,['run','operation','nodeResource','jvmResource','deadlineEpoch']);
  need(run(e.run)&&[e.operation,e.nodeResource,e.jvmResource].every(uuid)&&e.nodeResource!==e.jvmResource
    &&Number.isSafeInteger(e.deadlineEpoch)&&e.deadlineEpoch>0);
  const s=data(value,['schema','run','operation','nodeResource','jvmResource','caseId','stage','nonce','origin','deadlineEpoch']);
  need(s.schema===1&&Object.keys(e).every(k=>s[k]===e[k])&&s.caseId==='AUTH_MAIL'&&s.stage==='ADMIN_AUTH_MAIL'
    &&typeof s.nonce==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s.nonce)&&typeof s.origin==='string'&&s.origin.length<=64);
  let u;try{u=new URL(s.origin);}catch{fail();}const port=Number(u.port);
  need(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&port>=1024&&port<=65535&&![8080,4200].includes(port)&&s.origin===u.origin);return Object.freeze(s);
}
export function projectAdminOwnerDiagnostic(value,...extra){need(extra.length===0&&value&&typeof value==='object'&&!types.isProxy(value));
  const bools=['sequenceObserved','filesCreating','browserCreating','browserObserved','browserJoined','filesJoined','closed','artifactsObserved','artifactSafe',
    'captureSourceComplete','captureComplete','originalsVerified'];
  const optional=Object.hasOwn(value,'brokerProgress'),s=data(value,['schema','scope','code','cleanupCode','state',...bools,'registrations','counts','c3','passed','controlPassed','privacyVerified',...(optional?['brokerProgress']:[])]);
  need(s.schema===1&&s.scope==='OWN_ADMIN_BROWSER_ONLY'&&ownerCodes.includes(s.code)
    &&[null,'PRIVACY_ADMIN_OWNER_CLOSE','PRIVACY_ADMIN_OWNER_ARTIFACTS'].includes(s.cleanupCode)
    &&['OPENING_OR_RUNNING','CLOSING','CLOSED_PARTIAL'].includes(s.state)&&bools.every(k=>typeof s[k]==='boolean')
    &&integer(s.registrations,256)&&s.c3==='INCOMPLETE'&&s.passed===false&&s.controlPassed===false&&s.privacyVerified===false);
  s.counts=counts(s.counts);
  if(optional&&s.brokerProgress!==null)s.brokerProgress=progress(s.brokerProgress);
  if(s.sequenceObserved)need(s.code==='OK'&&s.closed&&s.browserJoined&&s.filesJoined&&s.captureSourceComplete&&s.captureComplete&&s.originalsVerified
    &&s.artifactsObserved&&s.artifactSafe&&!s.filesCreating&&!s.browserCreating&&nominalCounts(s.counts));return Object.freeze(s);
}
export function projectAdminDiagnostic(value,...extra){need(extra.length===0&&value&&typeof value==='object'&&!types.isProxy(value));
  const optional=Object.hasOwn(value,'applicationDiagnostic'),s=data(value,['schema','stage','owner',...(optional?['applicationDiagnostic']:[])]);
  need(s.schema===1&&stages.includes(s.stage));s.owner=s.owner===null?null:projectAdminOwnerDiagnostic(s.owner);
  if(optional&&s.applicationDiagnostic!==null)try{s.applicationDiagnostic=projectPrivacyApplicationDiagnostic(s.applicationDiagnostic);}catch{fail();}
  return Object.freeze(s);}
export function privacyAdminEnd(value,...extra){need(extra.length===0);
  need(value&&typeof value==='object'&&!types.isProxy(value));const optional=Object.hasOwn(value,'adminDiagnostic');
  const bools=['sequenceObserved','adminSequenceObserved','indexProbeObserved','appJoined','browserJoined','channelJoined','closed',
    'appCreating','channelCreating','ownerCreating','channelEof','channelFinished','captureComplete','originalsVerified','fdClosed'];
  const s=data(value,['schema','scope','caseId','stage','result','code','c3','passed','controlPassed','privacyVerified',...bools,
    'standbyProbes','counts','helperJavaHttp',...(optional?['adminDiagnostic']:[])]);
  need(s.schema===1&&s.scope==='OWNED_ADMIN_AUTH_MAIL_PARTIAL'&&s.caseId==='AUTH_MAIL'&&s.stage==='ADMIN_AUTH_MAIL'
    &&setupCodes.includes(s.code)&&s.result===(s.code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE')&&s.c3==='INCOMPLETE'
    &&s.passed===false&&s.controlPassed===false&&s.privacyVerified===false&&bools.every(k=>typeof s[k]==='boolean')
    &&integer(s.standbyProbes,1)&&s.helperJavaHttp===null);s.counts=counts(s.counts);
  need(s.sequenceObserved===s.adminSequenceObserved);
  if(s.sequenceObserved)need(s.code==='OK'&&s.standbyProbes===1&&s.indexProbeObserved&&s.appJoined&&s.browserJoined&&s.channelJoined&&s.closed
    &&!s.appCreating&&!s.channelCreating&&!s.ownerCreating&&s.channelEof&&s.channelFinished&&s.captureComplete&&s.originalsVerified&&s.fdClosed&&nominalCounts(s.counts));
  if(optional){need(s.code!=='OK');s.adminDiagnostic=projectAdminDiagnostic(s.adminDiagnostic);}return Object.freeze(s);
}
