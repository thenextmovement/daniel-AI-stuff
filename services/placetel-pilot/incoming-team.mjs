export const INBOUND_STAFF="0f828912-0611-4c89-a8d5-89ff52a6c202";
export const INBOUND_TEAM=[INBOUND_STAFF,"0f828912-0611-4c89-a8d5-89ff52a6c201","c618927b-6b4e-425d-917a-be72e7b905bf"];
export function incomingEligible(call,staffId,now=Date.now()){
 return INBOUND_TEAM.includes(staffId)&&call.direction==="inbound"&&(staffId===INBOUND_STAFF||(Number.isFinite(call.createdAt)&&now>=call.createdAt+10000));
}
