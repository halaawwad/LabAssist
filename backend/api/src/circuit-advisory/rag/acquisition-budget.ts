import {ApiBudget} from './providers';
import type {Sql} from './types';
/** Isolated technical acquisition grant. Does not increase any ordinary student's per-user API limits. */
export class AcquisitionBudget extends ApiBudget{
 constructor(private readonly sql:Sql,private readonly acquisitionScope:string){super(sql,acquisitionScope,120,960000,'authorized-source-acquisition');}
 override async reserve(inputUpperBound:number){
  if(!Number.isInteger(inputUpperBound)||inputUpperBound<1||inputUpperBound>6000)throw Error('Acquisition input bound');
  const micro=Math.ceil(inputUpperBound*.4+1600*1.6);
  await this.sql.query('SELECT labassist_wiring_rag.reserve_acquisition($1,$2,$3)',[this.acquisitionScope,inputUpperBound,micro]);
 }
}

export class RuntimeAcquisitionBudget extends AcquisitionBudget {
 private userLimit:ApiBudget;
 constructor(sql:Sql,scope:string,actorHash:string){super(sql,scope);this.userLimit=new ApiBudget(sql,scope+'-runtime-per-user',5,20000,actorHash);}
 override async reserve(inputUpperBound:number){await this.userLimit.reserve(inputUpperBound);await super.reserve(inputUpperBound);}
}
