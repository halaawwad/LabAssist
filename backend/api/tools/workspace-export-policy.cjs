exports.assertPublicWorkspace=raw=>{
 if(/gsk_[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|"(?:password_hash|token_hash|refresh_token|smtp_password)"/i.test(raw))throw Error('Secret pattern found; nothing exported');
 if(/"importedSourceId"/.test(raw))throw Error('Private uploaded originals must use a private database backup, not a public seed snapshot.');
 if(raw.includes('labassist-report-asset:v1:'))throw Error('Private report assets cannot be published in shared seed data. Back up private file storage separately; no snapshot was written.');
};
