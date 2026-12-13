import {sha256} from '@noble/hashes/sha256';
import {bytesToHex,utf8ToBytes} from '@noble/hashes/utils';
/** Version of actual electrical inputs,independent of which local/server reviewer finishes first. */
export const learningRevisionKey=(electricalInputKey:string)=>bytesToHex(sha256(utf8ToBytes(electricalInputKey)));
