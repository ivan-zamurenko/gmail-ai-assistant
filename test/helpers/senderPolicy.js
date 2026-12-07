export function senderPolicy(now=new Date().getTime()) {
  return {version:2,revision:1,issuedAt:now,expiresAt:now+7200000,
    senders:[{account:'8763L3',category:'food'},{account:'6339L3',category:'pharma'}]};
}
export function executionPlan(now=new Date().getTime()) {
  return {version:1,depot:'22',day:new Date(now).toISOString().slice(0,10),expiresAt:now+15*60000,
    targets:[{consNumber:'123456789',consId:'7654321',type:'PopUp'}],protectedSkipped:{food:0,pharma:0}};
}
