# تحقق V32: ربط المختبر بالمرشد والنواقص الكهربائية

التنفيذ موجود في فرع التكامل المحلي `codex/wiring-mentor-v32`، المبني على Main الخاص بـSprint8 مع دمج شغل المختبر. لم يُرفع إلى GitHub ولم تُطبّق هجرة على قاعدة الطلاب. الفحص استعمل قاعدة مستقلة `labassist_mentor_v32_test`.

## ما نُفذ وفُحص

- إرفاق التشبيكة الحالية غير المحفوظة بمحادثة Mentor الأصلية، وإعادة تحليلها على الخادم. التشخيص الذي يرسله المتصفح لا يُعتمد.
- حفظ لقطة مستقلة غير قابلة للتعديل لكل رسالة، مع تمييز الردود القديمة بعد تغيير الدارة. صلاحيات المحادثة الأصلية تبقى سارية. لا حفظ تلقائي للدارة ولا تعديل أسلاك.
- استعمال مسار التشبيك المحلي/RAG الحالي وموازنته، بدون فتح مسار إنفاق Learning AI منفصل. عند تعذر الاسترجاع يبقى التحليل المحلي فعالًا. لم تُنفذ استدعاءات مدفوعة بهذه الدفعة.
- إصلاح الفرق بين حد استهلاك أعلى محتمل وتجاوز مثبت بحد أدنى، وإظهار النواقص الدقيقة بدل الكتابة فوقها برسالة عامة.
- تخطيط النواقص لكل نسخة قطعة، وإبقاؤها متاحة Offline، وعدم سؤال مقاومة سلبية عن Firmware أو جهد تغذية موديول.

## نتائج التنفيذ

| الفحص | النتيجة |
|---|---|
| اختبارات الخادم الوحدوية | 2278 ناجح / 106 مجموعات؛ المجموع النهائي يجمع التشغيل الكامل وإعادة المجموعات الثلاث المتأثرة |
| تكامل Mentor وقاعدة البيانات والصلاحيات | 15 ناجح |
| الواجهة وتوافق شغل القطع المولدة والاستنتاج المشروط | 47 ناجح |
| إعادة الأطلس والدوائر المستقلة والحفظ المحلي | 20 اختبارًا ناجحًا؛ تشمل إعادة تنفيذ 512 تحليلًا للأطلس |
| واجهة فعلية بلا Mock لمحرك التشبيك | ظهور GPIO_POWER عند SG90 VCC→D8، اختفاؤه بعد التصحيح، رد Mentor ووسم اللقطة الحالية/القديمة: 3/3 ناجحة |
| TypeScript للخادم والواجهة | ناجح |
| مقارنة الصفوف القديمة | 0 تغيير عبر 12 جدولًا؛ الإثبات المنسوخ مستقل عن قاعدة الاختبار |

اختبارات KiCad الأصلية نجحت بعد تثبيت الاعتماد المحدد أصلًا بـMain، occt-import-js0.0.23، داخل بيئة الاختبار. لم يتغير كود توليد القطع الخاص بحلا. فحصا POLARITY وSPI_ROLE يقرآن الآن الرموز الأصلية في التشخيص الأساسي ونتائجه التابعة؛ الرموز المطلوبة والممنوعة لم تتغير، وأضيف إثبات أن القصر يُعد مرة واحدة وأن عكس التغذية الحقيقي يبقى مكتشفًا.

## أرقام الأطلس الأصلية: لا إعادة تصنيف صامتة

| الوضع | PASS | FAIL | BLOCKED التاريخي |
|---|---:|---:|---:|
| تلقائي | 205 | 13 | 38 |
| إعداد صريح | 218 | 0 | 38 |

تبقى علامة blockReason الأصلية في ملفات الأطلس؛ المراجعة السابقة فصلت ثماني حالات ذات نطاق ساكن محدود عن الثلاثين المتبقية، ولم تغير هذه العلامة. لا يوجد ادعاء أن الثلاثين حُلت أو أن الثلاثة عشر أصبحت PASS بالأطلس الأصلي. اختبارات الاستنتاج المشروط الجديدة مستقلة وتثبت غياب حكم سلامة أو خطأ Firmware مخمّن.

## الحالات الـ13: الشرط المحجوب

| الحالة | المعلومات المحذوفة من الاختبار التلقائي | الحكم التلقائي المدعوم |
|---|---|---|
| C03-B | {"pinFunctions":{"u":{"D22":"pwm"}}} | FIRMWARE_CONDITION؛ حالة مشروطة لا إثبات تشغيل |
| C13-B | {"pinFunctions":{"u":{"GPIO21":"i2c-sda","GPIO22":"i2c-scl"}},"i2cAddresses":{"dut":104}} | FLEXIBLE_BUS؛ حالة مشروطة لا إثبات تشغيل |
| C15-C | {"pinFunctions":{"u":{"D4":"gpio-output"}}} | FIRMWARE_CONDITION؛ حالة مشروطة لا إثبات تشغيل |
| C21-A | {"pinFunctions":{"u":{"D2":"gpio-input"}},"inputPullups":{"u":["D2"]}} | INPUT_FLOATING؛ حالة مشروطة لا إثبات تشغيل |
| C26-C | {"pinFunctions":{"u":{"D9":"pwm"}},"driverOutputStates":{"driver":{"OUT1":"high","OUT2":"low"}}} | DRIVER_CONDITION؛ حالة مشروطة لا إثبات تشغيل |
| C33-B | {"interfaceModes":{"dut":"lcd4-write"}} | LCD_READ_CONDITION؛ حالة مشروطة لا إثبات تشغيل |
| C34-B | {"pinFunctions":{"u":{"GPIO21":"i2c-sda","GPIO22":"i2c-scl"}},"i2cAddresses":{"dut":60}} | FLEXIBLE_BUS؛ حالة مشروطة لا إثبات تشغيل |
| C50-C | {"pinFunctions":{"u":{"GPIO17":"uart-tx","GPIO16":"uart-rx"}}} | FIRMWARE_CONDITION؛ حالة مشروطة لا إثبات تشغيل |
| C51-C | {"pinFunctions":{"u":{"GPIO23":"spi-mosi","GPIO19":"spi-miso","GPIO18":"spi-sck","GPIO25":"spi-cs"}}} | FLEXIBLE_BUS؛ حالة مشروطة لا إثبات تشغيل |
| C52-C | {"pinFunctions":{"u":{"GPIO17":"uart-tx","GPIO16":"uart-rx"}}} | FIRMWARE_CONDITION؛ حالة مشروطة لا إثبات تشغيل |
| I06-1 | {"pinFunctions":{"u":{"GPIO17":"uart-tx","GPIO16":"uart-rx"},"peer":{"RX":"uart-rx","TX":"uart-tx"}}} | FLEXIBLE_BUS؛ حالة مشروطة لا إثبات تشغيل |
| I06-4 | {"pinFunctions":{"u":{"GPIO17":"uart-tx","GPIO16":"uart-rx"},"peer":{"RX":"uart-rx","TX":"uart-tx"}},"uartBaud":{"u":115200,"peer":9600}} | FLEXIBLE_BUS؛ حالة مشروطة لا إثبات تشغيل |
| I08-2 | {"pinFunctions":{"u":{"D4":"pwm"}}} | FIRMWARE_CONDITION؛ حالة مشروطة لا إثبات تشغيل |

## الحالات الـ30: الناقص بالضبط

هذه قائمة مدخلات/مصادر ناقصة، وليست حقائق كهربائية معتمدة جديدة. لا تُستبدل مواصفات نسخة قطعة بمواصفات نسخة أخرى.

| الحالة | الناقص | سبب عدم الحسم |
|---|---|---|
| C17-A | Exact MQ-2 module and Winsen document revision؛ Evidence that VCC directly supplies the heater؛ Measured or bounded additional board current؛ Supply capacity at the intended warm-up condition | توثيق الموديول فعّال: التغذية الاسمية والسخان وAO/DO والإحماء. لا يوجد مخطط مُثبت يربط تسخين الشريحة بهذا الموديول مع حدود تيار اللوحة الكاملة؛ لا تُنقل مواصفة MQ-2 العارية إلى اللوحة. |
| C17-C | Same heater/module identity and topology as C17-A؛ A documented lower bound on demand and explicit source-current limit; a maximum alone cannot prove overload | سقف المصدر وحده لا يثبت الحمل الزائد؛ يلزم تيار حمل أدنى/معلوم وحالة تشغيل السخان، لا حد استهلاك أقصى أو قيمة نموذجية. |
| C25-A | Exact MG995 manufacturer/revision؛ Operating supply range؛ Startup/stall demand at specified voltage and mechanical load؛ Supply peak capacity | مجال جهد MG995 الموثق متاح؛ تيار البدء/التوقف والتحميل للنسخة الدقيقة غير مثبتين. لا تُستعار أرقام نسخة تجارية أخرى. |
| C26-A | Motor rated voltage and stall/startup current؛ Exact L298N module regulator/jumper arrangement؛ Load duty and cooling conditions | المثال القديم لمحرك عام9V لا يحدد مصنعًا أو ملفًا كهربائيًا. نموذج FA-130 الجديد1.5–3V ونقاط3V متاحان للأجزاء الجديدة فقط؛ لا يُعاد تفسير المحرك القديم به. |
| C26-D | Documented brushed bidirectional motor variant؛ Applied bridge states and reference orientation؛ Actual motion is outside static validation; swapping leads alone does not execute a motor | تبديل أطراف المحرك قابل للتحليل كهربائيًا؛ اتجاه الدوران الفعلي يحتاج حالة خرج الدرايفر وتسلسل التشغيل/الحمل. لا يُدّعى تنفيذ حركة. |
| C27-D | Actual coil mapping and step sequence؛ Requested sequence reversal; static wires do not execute steps | انعكاس دوران28BYJ يحتاج تسلسل أطوار وحالة محرك فعلية؛ الفحص الساكن يراجع المسارات والجهد/الملفات ولا ينفذ دورانًا. |
| C28-A | Active buzzer rated voltage/current؛ Relay contact rating at the load type؛ Explicit contact state and module identity | المثال بلا هوية محفوظة يبقى على ممثل3V القديم؛ حد30mA خاص بجهده الاسمي3V ولا يُنقل إلى5V. نموذج5V الجديد يحفظ هويته صراحة ولا يغيّر المثال أو تصنيف تلامسات الريليه. |
| C28-C | Documented minimum buzzer demand above the documented GPIO limit؛ Exact source/sink mode; no current is inferred from appearance | المثال لا يحدد تيارًا أدنى/معلومًا عند جهد GPIO ولا حالة HIGH. الحد الأقصى وحده لا يثبت تجاوزًا فعليًا. التنبيه المشروط موجود؛ لا يصنع المحرك حملًا زائدًا مؤكدًا. |
| C28-D | A documented low-current buzzer profile suitable for direct GPIO drive؛ Required bias/protection; generic active buzzer does not prove these | المثال يطلب ممثلًا منخفض التيار لكنه لا يحدد ممثلًا موثقًا أو تياره. ممثلا3V و5V موثقان ولا يعني ذلك ضمان تشغيل GPIO بتيار أقل من حدود لم توثق. |
| C30-A | Exact JD_VCC/VCC jumper and optocoupler topology؛ Per-coil current and simultaneous active-channel count؛ Supply capacity | مسار العزل وفرق تيار دخل العازل عن الملف موثقان؛ وضع الجمپر القديم وحمل الملفات/حدودها غير مثبتين. اختيار وضع الأجزاء الجديدة لا يكتب فوق النسخ القديمة. |
| C31-A | Exact eight-channel module topology؛ Coil demand per channel and all-active operating condition؛ Source capacity and control drive restrictions | تركيب8قنوات موثق، لكن تيار الملفات الفعلي وحالات القنوات المفعلة وقدرة المصدر لا تُستنتج من وصف تيار التحكم. |
| C31-B | All-eight active coil demand with documented lower bound؛ Explicit source current limit | لم يحدد المثال جميع حالات energized أو حدًا أدنى موثقًا للملفات الثمانية. لا يثبت عدد الأسلاك وحده استهلاكها المتزامن أو الحمل الزائد. |
| C33-A | Potentiometer position now supported but not specified by this baseline؛ Backlight identity/current-limiter arrangement؛ Actual LCD initialization and timing | توصيل4bit والكتابة والقطبية موجود. لا تكفي قيم Vf للباكلايت لتحديد مقاومة آمنة أو تياره؛ يلزم محدد تيار/تصنيف موثق وحالة تشغيل فعلية. |
| C47-A | Same motor and L298N module ratings as C26-A؛ Supply capacity, thermal conditions and protective parts | منظم L298N وجمپر5V ومساراته مفعّلة. حمل المحرك وحدود حرارة اللوحة وحالة الجمپر القديمة غير مثبتة؛ لا يُستخدم أقصى تيار الشريحة كميزانية موديول. |
| C47-C | Exact onboard regulator and jumper topology؛ Explicit regulator-enabled state and external 5V source route; IC datasheet alone does not prove a module conflict | تعارض التغذيتين مثبت عند تفعيل المنظم وتغذية خرج5V خارجيًا؛ المثال القديم لا يحدد الجمپر. الحالات الصريحة والجديدة اختُبرت وتُظهر الخطأ ثم تزيله بعد التصحيح. |
| C48-A | Verified compatible bipolar stepper model؛ A+/A- and B+/B- coil mapping؛ Phase current/resistance and TB6600 current-limit/input wiring | هوية المحرك وأزواج الملفات وحدود جهد موديول الدرايفر أصبحت موثقة. وضع DIP ومعنى peak/RMS غير معرّفين في الحالة/الدليل، وقدرة المصدر وظروف التشغيل غير محددة؛ التوصيل الصحيح مدعوم بشروط وليس تشغيلًا مضمونًا. |
| C48-B | Same bipolar motor identity as C48-A؛ An actual coil-to-input mutation; current catalog unipolar 28BYJ-48 is not silently substituted | المحرك الموافق عليه متاح الآن. لكن بيانات الحالة الأصلية لا تحتوي محركًا ولا سلك ملف إلى PUL؛ لا يمكن كشف خطأ غير موجود. نُفذت حالة إضافية فعلية بالتوصيل الخاطئ، ظهر الخطأ الأحمر وزال بعد التصحيح. |
| C48-C | Compatible motor and driver-output state؛ Active phase supply/current limit; no fault-current number is guessed | المحرك أصبح متاحًا. قصر مخرجي الجسر يظهر خطرًا مشروطًا إذا لم تُذكر حالتهما؛ عند التصريح بخروج HIGH/LOW المتعاكسين في الحالة الإضافية يكشف المحرك خطأً مؤكدًا. لا نخترع حالة energized من الأسلاك. |
| C49-D | A specified single-channel low-side DC load and rated current؛ Protection/clamp route and driven input state؛ A coil sequence fixture is not proof of a different DC-load application | مخارج ULN2003 للسحب الأرضي ومسار دايودات الحماية موثقة. حمل المحرك وحالة التفعيل وميزانية التيار/الحرارة للتركيب الكامل ما زالت مشروطة. |
| C50-A | Exact ESP-01 revision and boot/reset straps؛ 3.3V supply peak capability؛ Actual reset event and firmware UART mapping | ممثل ESP-01S الدقيق مفعل3.0–3.6V، وتوصية مصدر>300mA تُراجع تلقائيًا. قمة300mA نموذجية وليست حدًا مضمونًا؛ حالة الإقلاع والرجوع/CH_EN لا تثبتها الأسلاك وحدها. |
| C50-D | GPIO0 level at a defined reset event؛ Exact module boot-strapping requirements; static wiring cannot execute a reset | GPIO0 المنخفض له شرط عند reset؛ لا يثبت السلك توقيت إعادة الضبط أو حالة البرنامج الحالية. لا يُدّعى تشغيل Firmware. |
| C52-B | Documented RXD maximum for the selected HC-05 breakout؛ Actual input divider/level shifter circuit; bare-chip limits are not copied into an unidentified board | تفصل المراجعة VCC5V عن UART3.3V وتعرض شرط/خطر الإشارة. لا يوجد حد مطلق موثق للوحة الكاملة يسمح بتحويل القيمة الاسمية إلى حكم تلف أو تجاوز مطلق. |
| C52-D | Exact KEY/STATE/default-mode behavior؛ Firmware and power-up state; unconnected optional pins are not automatically a fault | ترك KEY/STATE بلا أسلاك لا يثبت نمط البيانات أو baud الحالي. اقتراح الاتصال مشروط بمطابقة إعداد التشغيل. |
| C53-C | Original CE and CSN firmware bindings؛ Connection change with genuinely unchanged firmware; both pins are GPIO-controlled so their semantic roles cannot be deduced from generic GPIO labels | تبديل CE/CSN مع unchanged firmware يحتاج ربطًا معروفًا لأطراف هذا الجهاز داخل البرنامج، وليس قدرات GPIO العامة فقط. نسختا plus/non-plus مفصولتان؛ لا يُخترع ربط البرنامج. |
| C54-A | Pump rated voltage and startup/stall current؛ Relay DC inductive-load contact rating؛ Documented suppression topology and source capacity | اسم R3856–12V التجاري لا يحدد مصنعًا/ملفًا موثقًا للتيار والبدء/التوقف وحمل التلامسات. لا يُنقل تيار مضخة أو محرك مشابه. |
| C54-C | Pump startup demand lower bound and duration؛ Source peak capability at that duration | حد المصدر المعلن لا يثبت التجاوز دون تيار مضخة معلوم/أدنى وحالة الحمل. يبقى مسار الحماية/القيادة قابلًا للفحص دون تخمين الاستهلاك. |
| I01-A | Pump/relay ratings and suppression as C54-A؛ Exact DHT module pull-up and LCD I2C variant/address؛ Common-ground/isolation conditions for the chosen modules | مسارات Analog/Digital/I2C والريليه منفصلة وتُفحص. ميزانية المشروع الكامل تعتمد على مضخة R385 والملفات غير المحددة، فلا يُنسب تيارها إلى GPIO أو يُختلق. |
| I02-A | Verified MG995 supply range at 5V؛ Both servos simultaneous peak/stall demand؛ Source peak rating and explicit USB isolation | الجهد والأرضي والإشارات تفحص؛ ربط سيرفوهات متعددة لا يعطي تياراتها المتزامنة/التوقف وحدود مصدرها الحقيقية. |
| I02-1 | Documented simultaneous peak-current lower bound for both servos؛ Explicit source-current limit; no fabricated servo stall current | لا يمكن تأكيد overload للمصدر من عدد السيرفوهات وحده دون تيار أدنى/حالة تشغيل معروفة. يظل نقص القدرة معلومة ناقصة لا خطأ مؤكدًا. |
| I08-A | Motor and L298N module variant/rating؛ Independent logic/motor power topology؛ Stall current, source limit and thermal/protection conditions | أدوار التحكم والحمل والدرايفر تفحص. هوية المحرك العام وحدود تياره وحالته والتبريد غير معروفة؛ لا تُنقل مواصفات FA-1303V إلى مثال قديم بجهد آخر. |

## إثبات قابل للمراجعة

- [سجل التنفيذ الآلي](v32-execution-receipt.json)
- [النواقص بصيغة CSV](v32-remaining-inputs.csv)
- [إثبات واجهة Mentor](mentor-v32-browser.json)
- [الخطأ داخل المختبر](screenshots/mentor-v32-actual-fault.png)
- [الدارة بعد التصحيح وتاريخ المحادثة](screenshots/mentor-v32-corrected-and-history.png)
- [الحفاظ على البيانات القديمة](data-preservation-v32.json)

النتيجة فحص كهربائي ساكن؛ لم تُنفذ محاكاة حركة أو Firmware أو تجارب فعلية على قطع مادية. لم تُزد ميزانية OpenAI.
