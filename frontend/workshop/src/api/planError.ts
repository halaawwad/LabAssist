export function planErrorMessage(error:unknown,ar:boolean) {
 const e=error as {status?:number;detail?:string},d=e?.detail||'',id=d.match(/^Table ((?:R|C)\d+):/)?.[1],t=(en:string,a:string)=>(id?(ar?`الطاولة ${id}: `:`Table ${id}: `):'')+(ar?a:en)
 if(e?.status===0)return t('Connection interrupted. Your draft is still here; check the connection and retry.','انقطع الاتصال. المسودة ما زالت موجودة؛ تحقق من الاتصال وأعد المحاولة.')
 if(e?.status===401)return t('Sign in again, then reopen the distribution.','سجّل الدخول مجددًا ثم افتح التوزيع.')
 if(/Map or groups changed|Plan changed|Unknown table identifier/.test(d))return t('The saved map or group roster changed since this draft. Close it and request a fresh suggestion; nothing from this attempt was saved.','تغيّرت الخريطة المحفوظة أو المجموعات منذ إنشاء المسودة. أغلقها واطلب اقتراحًا جديدًا؛ لم يُحفظ تعديل من هذه المحاولة.')
 if(/chair space|clear aisle/.test(d))return t('A table overlaps the space needed for chairs and the aisle. Move it farther away or adjust its dimensions, then check the draft. Nothing was saved.','إحدى الطاولات تزاحم مساحة الكراسي والممر. أبعدها أو عدّل قياسها، ثم افحص المسودة. لم يُحفظ شيء.')
 if(/usable room/.test(d))return t('A table is too close to the room boundary or entrance. Move it inside the usable area. Nothing was saved.','إحدى الطاولات قريبة من حدود الغرفة أو المدخل. حرّكها داخل المساحة المتاحة. لم يُحفظ شيء.')
 if(/dimensions must|resized/.test(d)||e?.status===400)return t('Check the table dimensions: 0.5–4 metres per side. A round table uses one diameter. Nothing was saved.','راجع قياسات الطاولة: من 0.5 إلى 4 م لكل بُعد، والدائرية لها قطر واحد. لم يُحفظ شيء.')
 if(/equal diameter/.test(d))return t('Use the same diameter in both directions for a round table. Nothing was saved.','الطاولة الدائرية يجب أن يكون قطرها متساويًا بالاتجاهين. لم يُحفظ شيء.')
 if(/Insufficient map space/.test(d))return t('Some groups still have no table. Add suitable tables and recheck the draft before applying.','بعض المجموعات ما زالت بلا طاولة. أضف طاولات مناسبة وافحص المسودة قبل التطبيق.')
 if(/base tables|occupied table/.test(d))return t('Keep the original base and all occupied tables in the draft. Nothing was saved.','أبقِ طاولات الأساس والطاولات المحجوزة داخل المسودة. لم يُحفظ شيء.')
 return t('Could not apply. Nothing was saved; the draft is preserved. Check it and retry.','تعذّر التطبيق. لم يُحفظ شيء؛ المسودة ما زالت بالمعاينة. افحصها وأعد المحاولة.')
}
