import { candidateValidationErrors } from '../../src/generated-catalog/candidate-validation';
import { engineering, terminal } from '../helpers/component-extraction';

it('rejects duplicate physical contacts and undocumented electrical claims',()=>{
  const first=terminal('A',{number:1,kind:'digital',function:'signal',wireable:true,electricalEvidence:{status:'UNKNOWN',sourceIndex:null}});
  const second=terminal('B',{number:1});
  const model={...engineering({terminals:[first,second]}),units:'mm'} as any;
  expect(candidateValidationErrors(model).join(' ')).toContain('duplicate physical terminal number');
  expect(candidateValidationErrors(model).join(' ')).toContain('Unsubstantiated terminal electrical function');
});
it('rejects duplicate part IDs and invalid material values',()=>{
  const model={...engineering(),units:'mm'} as any;
  model.bodies.push({...model.bodies[0]!,material:{...model.bodies[0]!.material,roughness:3}});
  expect(candidateValidationErrors(model).join(' ')).toContain('duplicate part ID');
  expect(candidateValidationErrors(model).join(' ')).toContain('Invalid material');
});
