import {extractDocumentedPinRows} from '../../src/generated-catalog/pin-table';
it('extracts explicit numbered rows without treating prose or array order as physical numbering',()=>{
 expect(extractDocumentedPinRows('Pin configuration\n1 VCC Supply input\n2 GND Common ground',0,3)).toEqual([{number:1,name:'VCC',description:'Supply input',sourceIndex:0,pageNumber:3},{number:2,name:'GND',description:'Common ground',sourceIndex:0,pageNumber:3}]);
 expect(extractDocumentedPinRows('Vin - power input\nGND - common ground',0,6)).toEqual([]);
 expect(extractDocumentedPinRows('1 VCC Supply input\n1 GND Ground return',0,3)).toEqual([]);
});
