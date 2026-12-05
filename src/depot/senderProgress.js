import { depotSenderScan } from './senderScan.js';
/** Only bounded counters leave the page; polling never changes depot data. */
export async function runSenderScan(tabId,accounts,onProgress) {
  const nonce=onProgress?globalThis.crypto.randomUUID():'';
  let timer,polling;
  const poll=()=>{
    if(polling)return;
    polling=chrome.scripting.executeScript({target:{tabId},world:'MAIN',args:[nonce],func:expected=>{
      const value=window.__dpdSenderProgress;
      if(!value||value.nonce!==expected||!['depot-probe','listing'].includes(value.stage)
        || ![value.current,value.total].every(number=>Number.isInteger(number)&&number>=0&&number<=10000)
        || value.current>value.total)return null;
      return {stage:value.stage,current:value.current,total:value.total};
    }}).then(([injection])=>{if(injection?.result)onProgress(injection.result);}).catch(()=>{}).finally(()=>{polling=null;});
  };
  try {
    if(onProgress)timer=setInterval(poll,2000);
    const [injection]=await chrome.scripting.executeScript({target:{tabId},func:depotSenderScan,args:nonce?[accounts,nonce]:[accounts],world:'MAIN'});
    return injection?.result;
  } finally {clearInterval(timer);if(polling)await polling;}
}
