const test=require('node:test'),assert=require('node:assert/strict');const {assertPublicWorkspace}=require('../../tools/workspace-export-policy.cjs');
test('public repository project content remains exportable',()=>assert.doesNotThrow(()=>assertPublicWorkspace(JSON.stringify({name:'CropBot',students:['نور عويسي','حلا عواد'],source:'https://repository.najah.edu/items/example'}))));
test('private asset references fail before a snapshot can be written',()=>assert.throws(()=>assertPublicWorkspace(JSON.stringify({url:'labassist-report-asset:v1:["file-id"]'})),/Private report assets/));
test('authentication fields and recognizable secret strings are never exported',()=>{for(const data of [{password_hash:'fake'}, {text:'gsk_'+'x'.repeat(30)},{refresh_token:'fake'}])assert.throws(()=>assertPublicWorkspace(JSON.stringify(data)),/Secret pattern/);});

test('uploaded report references cannot be published as seed data',()=>assert.throws(()=>assertPublicWorkspace(JSON.stringify({importedSourceId:'private-file'})),/Private uploaded originals/));
