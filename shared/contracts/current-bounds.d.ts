/** Values are declared operating inputs, not automatically approved manufacturer specifications. */
export type CurrentBounds={min?:number;typical?:number;max?:number};
export type LoadCurrentProfile={state?:'continuous'|'startup'|'stall';durationMs?:number;continuous?:CurrentBounds;startup?:CurrentBounds;stall?:CurrentBounds;relayChannels?:Record<string,{active?:boolean;current:CurrentBounds}>;operatingCondition:string};
export type SourceCurrentCapacity={continuous:number;peak?:number;peakDurationMs?:number};
