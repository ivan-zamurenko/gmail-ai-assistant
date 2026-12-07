import { setStatus } from './statusHelper.js';
/** The bot owns sender policy and reschedule orchestration. */
export function initDepotFlow({depotStatusDot,depotStatusLabel,depotMessage,
  scanCADBtn,scanDriveBtn,retryRescheduleBtn,cancelScanBtn,scanProgress}) {
  const guidance=()=>setStatus(depotStatusDot,depotStatusLabel,depotMessage,'error',
    'Use /reschedule in Discord. Sender protection is managed by the bot.');
  for(const button of [scanCADBtn,scanDriveBtn,retryRescheduleBtn])button.addEventListener('click',guidance);
  if(cancelScanBtn)cancelScanBtn.hidden=true;
  if(scanProgress)scanProgress.hidden=true;
}
