type Text = [string, string, string];
export const EXPANDED_COPY: Record<
  string,
  { title: Text; reason: Text; effect: Text; action: Text }
> = {
DOCUMENTED_VIRTUAL_MODEL: {"title": ["نموذج افتراضي موثّق", "Documented virtual model", "نموذج virtual موثّق"], "reason": ["الأطراف مرتبطة بمرجع محدد، ولا يثبت ذلك هوية قطعة فعلية.", "Terminals are bound to a specific reviewed reference, not an unidentified physical part.", "الأطراف مرتبطة بمرجع محدد؛ مش إثبات لهوية قطعة فعلية."], "effect": ["الحساب الساكن لا يثبت التشغيل أو السلامة.", "Static analysis does not prove operation or safety.", "Static analysis مش ضمان تشغيل أو سلامة."], "action": ["راجع شروط المرجع ومسار التيار.", "Review the cited conditions and current path.", "راجع شروط المرجع ومسار التيار."]},
DOCUMENTED_LED_PROJECTION: {"title": ["حساب تيار مشروط", "Conditional channel-current projection", "حساب تيار channel مشروط"], "reason": ["الحساب يفترض مستوى قيادة وجهدًا أماميًا نموذجيًا؛ لا يستنتج حالة البرنامج.", "The projection assumes a driver level and typical forward voltage; firmware state is not inferred.", "الحساب بيفترض HIGH وVf نموذجي، مش تشغيل فعلي."], "effect": ["الحساب الساكن لا يثبت التشغيل أو السلامة.", "Static analysis does not prove operation or safety.", "Static analysis مش ضمان تشغيل أو سلامة."], "action": ["راجع شروط المرجع ومسار التيار.", "Review the cited conditions and current path.", "راجع شروط المرجع ومسار التيار."]},
DOCUMENTED_LED_AGGREGATE: {"title": ["مجموع تيارات مشروط", "Conditional aggregate projection", "مجموع تيارات مشروط"], "reason": ["مجموع الفروع يفترض تشغيلها معًا؛ تبقى حدود المنفذ وظروف التشغيل مستقلة.", "The branch sum assumes simultaneous drive; port limits and operating conditions remain separate.", "المجموع بيفترض كل channels شغالة؛ حدود المنفذ وشروطه لسه مستقلة."], "effect": ["الحساب الساكن لا يثبت التشغيل أو السلامة.", "Static analysis does not prove operation or safety.", "Static analysis مش ضمان تشغيل أو سلامة."], "action": ["راجع شروط المرجع ومسار التيار.", "Review the cited conditions and current path.", "راجع شروط المرجع ومسار التيار."]},
LED_CURRENT_LIMIT: {"title": ["تحديد تيار القناة غير مثبت", "Channel current limiting is not established", "تحديد تيار channel مش مثبت"], "reason": ["المسار لا يحتوي مقاومة فعالة ولا حد تيار موثق للمصدر.", "The path has no effective resistor or established source-current limiting.", "المسار بلا مقاومة فعالة أو current limit موثّق."], "effect": ["الحساب الساكن لا يثبت التشغيل أو السلامة.", "Static analysis does not prove operation or safety.", "Static analysis مش ضمان تشغيل أو سلامة."], "action": ["راجع شروط المرجع ومسار التيار.", "Review the cited conditions and current path.", "راجع شروط المرجع ومسار التيار."]},
  INCOMPLETE: {
    title: ["توصيل غير مكتمل", "Incomplete connection", "توصيل غير مكتمل"],
    reason: [
      "القطعة بلا أطراف متصلة؛ لا نستنتج أنها تعمل.",
      "The component has no connected terminals; operation is not established.",
      "القطعة بلا أطراف متصلة؛ لا نستنتج أنها تعمل.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  IDENTITY: {
    title: ["هوية القطعة غير محسومة", "Unresolved component identity", "هوية القطعة غير محسومة"],
    reason: [
      "معرّف الكتالوج لا يثبت موديل اللوحة الفعلي.",
      "Catalog identity does not establish the physical board revision.",
      "معرّف الكتالوج لا يثبت موديل اللوحة الفعلي.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  BREADBOARD: {
    title: [
      "تحقق من جسور البردبورد الفعلية",
      "Verify physical breadboard continuity",
      "تحقق من جسور البردبورد الفعلية",
    ],
    reason: [
      "النموذج يستخدم مسارات الكتالوج؛ قد تختلف قطوع مسارات التغذية في القطعة الحقيقية.",
      "The graph uses catalog strips; physical power rails may have different center splits.",
      "النموذج يستخدم مسارات الكتالوج؛ قد تختلف قطوع مسارات التغذية في القطعة الحقيقية.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  CAPABILITY: {
    title: ["وظيفة غير مدعومة للطرف", "Unsupported pin function", "وظيفة غير مدعومة للطرف"],
    reason: [
      "الوظيفة المطلوبة تخالف إمكانات الطرف الموثقة.",
      "The requested function conflicts with documented pin capabilities.",
      "الوظيفة المطلوبة تخالف إمكانات الطرف الموثقة.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  CAPABILITY_UNKNOWN: {
    title: ["إمكانات الطرف غير موثقة", "Unknown pin capabilities", "إمكانات الطرف غير موثقة"],
    reason: [
      "لا يوجد مصدر يثبت الوظيفة المطلوبة لهذا الإصدار.",
      "No source establishes this function for the exact revision.",
      "لا يوجد مصدر يثبت الوظيفة المطلوبة لهذا الإصدار.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  SUPPLY_UNKNOWN: {
    title: ["تغذية غير مثبتة", "Unestablished supply", "تغذية غير مثبتة"],
    reason: [
      "لم يثبت مسار جهد التغذية لهذا الطرف.",
      "A valid supply voltage path has not been established for this terminal.",
      "لم يثبت مسار جهد التغذية لهذا الطرف.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  CONDITIONAL_SHORT: {
    title: [
      "قصر محتمل عند إغلاق المفتاح",
      "Possible short when contact closes",
      "قصر محتمل عند إغلاق المفتاح",
    ],
    reason: [
      "حالة المفتاح مجهولة؛ إغلاقه يربط طرفَي المصدر.",
      "The contact state is unknown; closing it joins opposite source terminals.",
      "حالة المفتاح مجهولة؛ إغلاقه يربط طرفَي المصدر.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  PROTECTION_UNKNOWN: {
    title: [
      "حماية الحمل وظروفه غير مثبتة",
      "Unverified load protection",
      "حماية الحمل وظروفه غير مثبتة",
    ],
    reason: [
      "تيار البدء أو التوقف والحماية ومواصفات الموديول لم تثبت.",
      "Inrush or stall current, suppression and module limits are unverified.",
      "تيار البدء أو التوقف والحماية ومواصفات الموديول لم تثبت.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  BUS_CROSSED: {
    title: ["خلط خطوط الناقل", "Crossed bus roles", "خلط خطوط الناقل"],
    reason: [
      "وظيفتان مختلفتان للناقل على الشبكة الكهربائية نفسها.",
      "Different bus signals occupy the same electrical net.",
      "وظيفتان مختلفتان للناقل على الشبكة الكهربائية نفسها.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  SPI_ROLE: {
    title: ["خلط وظائف SPI", "Mixed SPI roles", "خلط وظائف SPI"],
    reason: [
      "خطوط الساعة والبيانات والاختيار ليست قابلة للاستبدال.",
      "Clock, data and chip-select signals are not interchangeable.",
      "خطوط الساعة والبيانات والاختيار ليست قابلة للاستبدال.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  UART_NO_DRIVER: {
    title: [
      "ناقل UART بلا مرسل مثبت",
      "UART has no established transmitter",
      "ناقل UART بلا مرسل مثبت",
    ],
    reason: [
      "يوجد أكثر من دخل استقبال دون طرف إرسال مثبت.",
      "Multiple receive inputs have no established transmitting endpoint.",
      "يوجد أكثر من دخل استقبال دون طرف إرسال مثبت.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  I2C_PULLUP: {
    title: ["مقاومات سحب I2C غير مثبتة", "Unverified I2C pull-ups", "مقاومات سحب I2C غير مثبتة"],
    reason: [
      "وجود SDA وSCL لا يثبت مقاومات السحب أو جهدها.",
      "SDA/SCL connectivity does not establish pull-up presence or voltage.",
      "وجود SDA وSCL لا يثبت مقاومات السحب أو جهدها.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  I2C_TIMING: {
    title: ["توقيت I2C يحتاج تحققًا", "I2C timing requires verification", "توقيت I2C يحتاج تحققًا"],
    reason: [
      "التردد وسعة الناقل ومقاومات السحب تحدد زمن الصعود.",
      "Clock frequency, bus capacitance and pull-up resistance constrain rise time.",
      "التردد وسعة الناقل ومقاومات السحب تحدد زمن الصعود.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  I2C_ADDRESS: {
    title: [
      "عنوان I2C غير مثبت أو متكرر",
      "Unknown or duplicate I2C address",
      "عنوان I2C غير مثبت أو متكرر",
    ],
    reason: [
      "الأجهزة على الناقل تحتاج عناوين متوافقة وغير متعارضة.",
      "Shared targets require compatible nonconflicting addresses.",
      "الأجهزة على الناقل تحتاج عناوين متوافقة وغير متعارضة.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  RESISTOR_POWER: {
    title: [
      "قدرة المقاومة تحتاج تحققًا",
      "Resistor power requires verification",
      "قدرة المقاومة تحتاج تحققًا",
    ],
    reason: [
      "حساب التيار والقدرة صالح فقط لفرع مقاومي وجهد مرجعي معلومين.",
      "Current and power estimates require a supported resistive branch and known reference.",
      "حساب التيار والقدرة صالح فقط لفرع مقاومي وجهد مرجعي معلومين.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  POWER_BUDGET: {
    title: [
      "ميزانية تيار التغذية غير كافية أو ناقصة",
      "Insufficient or incomplete power budget",
      "ميزانية تيار التغذية غير كافية أو ناقصة",
    ],
    reason: [
      "لا نعتمد تيار الكتالوج الافتراضي؛ يلزم حد المصدر وتيار كل حمل وظروف تشغيله.",
      "Default catalog current is not a rating; source limit and every consumer operating envelope are required.",
      "لا نعتمد تيار الكتالوج الافتراضي؛ يلزم حد المصدر وتيار كل حمل وظروف تشغيله.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  DECLARED_BUDGET: {
    title: [
      "حساب مشروط ببيانات التشغيل المعلنة",
      "Budget conditional on declared inputs",
      "حساب مشروط ببيانات التشغيل المعلنة",
    ],
    reason: [
      "نجاح الحساب لا يوثق صحة تصنيفات المصدر والأحمال الفعلية.",
      "Passing arithmetic does not independently verify physical source or load declarations.",
      "نجاح الحساب لا يوثق صحة تصنيفات المصدر والأحمال الفعلية.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  DIVIDER: {
    title: ["تحليل مقسم جهد مشروط", "Conditional voltage divider analysis", "تحليل مقسم جهد مشروط"],
    reason: [
      "الحساب لمقسم مقاومين ومدخل عالي الممانعة فقط؛ ليس محول مستويات عامًا.",
      "The calculation supports two resistors and a declared high-impedance input, not a general logic-level converter.",
      "الحساب لمقسم مقاومين ومدخل عالي الممانعة فقط؛ ليس محول مستويات عامًا.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
  ADC_RANGE: {
    title: [
      "جهد خارج مجال ADC المفترض",
      "Voltage outside assumed ADC range",
      "جهد خارج مجال ADC المفترض",
    ],
    reason: [
      "يجب توثيق مرجع ADC والتحميل والتفاوت قبل اعتماد القراءة.",
      "ADC reference, loading and tolerances must be verified before relying on the reading.",
      "يجب توثيق مرجع ADC والتحميل والتفاوت قبل اعتماد القراءة.",
    ],
    effect: [
      "قد تفشل الدارة أو تتضرر القطع حسب الحالة المفصلة.",
      "Operation or component integrity may be affected as detailed below.",
      "قد تفشل الدارة حسب الحالة.",
    ],
    action: [
      "راجع التفاصيل والمراجع وأكمل المعلومات المطلوبة قبل التوصيل الفعلي.",
      "Review the details and sources; supply missing conditions before physical wiring.",
      "راجع التفاصيل والأدلة وكمل بيانات التشغيل.",
    ],
  },
};

const functionalMessages:Record<string,[string,string,string,string]>={
 SIGNAL_CONSTANT:["إشارة ثابتة لا تتحكم بالسيرفو","Static voltage cannot control a servo","طرف الإشارة يحتاج نبضات تحكم، وليس جهد تغذية ثابتًا أو أرضيًا.","The signal requires control pulses, not a supply rail or ground."],
 FUNCTION_DIRECTION:["طرف إدخال لا يولّد إشارة السيرفو","An input cannot generate servo control","الطرف موثق كمدخل فقط أو مضبوط على الإدخال؛ لن يولّد النبضات المطلوبة.","The pin is input-only or configured as an input and cannot generate control pulses."],
 FUNCTION_ADC:["الإشارة التناظرية تحتاج طرف ADC مناسب","Analog signal requires a compatible ADC","الخرج تناظري؛ الطرف المتصل لا يملك ADC موثقًا أو مضبوط لوظيفة أخرى.","The connected analog output requires an ADC; this pin lacks a documented ADC or has a conflicting declared function."],
 FUNCTION_BIDIRECTIONAL:["اتصال DHT يحتاج طرفًا ثنائي الاتجاه","DHT requires bidirectional signaling","قراءة DHT تحتاج قيادة الطرف ثم استقباله؛ الطرف المحدد إدخال فقط.","DHT communication needs output initialization and input sampling; this pin is input-only."],
 SIGNAL_MODE:["نوع الإشارة لا يناسب التحكم بالسيرفو","Declared signal is unsuitable for servo control","PWM بنسبة تشغيل أو تشغيل وإطفاء عادي ليس بديلًا مثبتًا عن نبضات مكتبة السيرفو.","Duty-cycle PWM or static on/off is not a documented substitute for a servo pulse generator."],
 SIGNAL_CONFIGURATION:["طريقة توليد إشارة السيرفو غير محددة","Servo pulse generation is unspecified","حدد Servo control وطريقة التشغيل؛ الطرف الرقمي العادي قد يصلح ولا نشترط Hardware PWM.","Declare servo control and the firmware timing method; hardware PWM is not mandatory."],
 TIMER_CONFLICT:["تعارض مؤقت Servo مع Hardware PWM","Servo timer conflicts with hardware PWM","مكتبة Arduino Servo AVR 1.2.2 المختارة تستخدم Timer1 على UNO/Nano وتمنع PWM على D9 وD10.","The selected Arduino Servo AVR 1.2.2 configuration uses Timer1 on UNO/Nano and conflicts with PWM on D9/D10."],
};
for(const [code,[ar,en,reasonAr,reasonEn]] of Object.entries(functionalMessages))EXPANDED_COPY[code]={
 title:[ar,en,ar],reason:[reasonAr,reasonEn,reasonAr],
 effect:["قد لا تؤدي الدارة الوظيفة المطلوبة حتى لو لم يوجد خطأ جهد.","The intended function may fail even without a voltage error.","ممكن الـcircuit ما تؤدي الوظيفة المطلوبة."],
 action:["اختر طرفًا يدعم الوظيفة واضبط طريقة التشغيل، ثم أعد الفحص. راجع مستويات الجهد والتغذية أيضًا.","Choose a capable pin and the intended operating mode, then revalidate. Check supply and logic levels separately.","اختَر pin مناسب واضبط operating mode وأعد الفحص."]};

EXPANDED_COPY["VIRTUAL_PROFILE"]={title:['ملف تعليمي افتراضي معلن','Declared educational virtual profile','افتراضات الـvirtual profile'],reason:['يفترض ملف مساحة العمل USB 5V للوحة الكلاسيكية ما لم توجد تغذية خارجية أو يحدد غير ذلك. ليست حقيقة عن USB الفعلي.','The workspace assumes classic-board USB5V unless external power or another mode is declared; physical USB is not proven.','USB5V virtual assumption؛ مش إثبات لتغذية فعلية.'],effect:['قدرة المصدر وظروف القطع الفعلية بحاجة تحقق.','Physical current capacity and component conditions remain unverified.','قدرة المصدر الفعلية غير مثبتة.'],action:['غيّر وضع التغذية من الإعدادات المتقدمة عند الحاجة.','Override power mode in advanced settings.','غيّر power mode عند الحاجة.']};

for(const [code,ar,en] of [
 ['DC_LED_CURRENT','تيار LED التقديري مرتفع ضمن النموذج التعليمي','LED estimated current exceeds the educational target'],
 ['DC_LED_LIMIT','لا توجد مقاومة فعالة تحد تيار LED','No effective LED current-limiting resistance'],
 ['DC_ESTIMATE','حساب DC مشروط للدارة','Conditional DC circuit calculation'],
 ['DC_LED_POLARITY','راجع قطبية LED','Check LED polarity'],
 ['DC_RESISTOR_RATING','قدرة المقاومة التقديرية تحتاج مراجعة','Review estimated resistor power'],
 ['DC_UNSUPPORTED','الحساب العددي يحتاج دارة أو نموذجًا أكمل','DC calculation needs complete topology and supported models'],
 ['GPIO_LED_RETURN','LED بين طرفَي GPIO: حالات التشغيل مشروطة','GPIO-to-GPIO LED drive requires explicit output states']
 ])EXPANDED_COPY[code!]={title:[ar!,en!,ar!],reason:['الحساب مبني على المصادر والمقاومات ومسار التيار الفعلي مع افتراضات النموذج المذكورة.','Calculated from sources, resistor network and current return under the stated model assumptions.','حساب الـDC حسب الشبكة والافتراضات المذكورة.'],effect:['الأرقام تقديرية وليست قياسًا فعليًا أو محاكاة SPICE. قد يتجاوز التيار أو القدرة الحدود المسموحة.','These are estimates, not measurements or SPICE simulation. Current/power may exceed supported limits.','تقدير مش قياس فعلي؛ افحص current وpower limits.'],action:['صحح التوصيل أو قيمة المقاومة، وراجع حدود LED وGPIO وقدرة المقاومة والمصدر الفعلية.','Correct topology/resistance and verify actual LED, GPIO, resistor and source limits.','راجع التوصيل وقيم R وحدود القطع وأعد الفحص.']};

EXPANDED_COPY['STEPPER_DRIVER']={title:['ملف المحرك الخطوي متصل بـGPIO دون إثبات Driver مناسب','Stepper coil on GPIO without a validated driver','Stepper coil تحتاج Driver'],reason:['توصيل ملف المحرك مباشرة بطرف متحكم لا يثبت توفر التيار والحماية الحثية اللازمين.','A direct controller-to-coil connection does not establish adequate current drive or inductive protection.','GPIO مش Driver للملف؛ لازم نتحقق من current والحماية.'],effect:['قد يحدث تحميل زائد أو جهد حثي؛ لا نحسب شدته دون بيانات الملف.','Overload or inductive voltage may occur; magnitude is unknown without winding data.','ممكن overload أو جهد حثي؛ القيم غير موثقة.'],action:['استخدم Driver متوافقًا مع ترتيب ملفات هذا المحرك وتحقق من التغذية والتيار ودايودات الحماية.','Use a driver matching this winding topology; verify supply, current and flyback protection.','اختَر Driver حسب الملفات والتغذية والحماية.']};

EXPANDED_COPY['LED_BRANCH']={title:['فرع إضاءة دون محدد تيار موثّق','LED segment without documented current limiting','فرع إضاءة يحتاج current limiting'],reason:['فرع الإضاءة متصل بمصدر أو GPIO دون مسار موثق لتحديد التيار.','The light-emitting branch is directly on a supply or GPIO without documented current limiting.','فرع الإضاءة مشبوك بدون current limiting موثق.'],effect:['قد يتجاوز التيار الحدود؛ لا نفترض قطبية المشترك أو جهد LED المجهول.','Current limits may be exceeded; common polarity and unknown forward voltage are not assumed.','ممكن يتجاوز current limits؛ بيانات LED ناقصة.'],action:['حدد common-anode/cathode وضع محدد تيار لكل قناة أو Driver مناسب ثم أعد الفحص.','Select the exact common-anode/cathode variant; add per-channel limiting or a suitable driver and revalidate.','حدد variant وأضف resistor لكل channel أو Driver مناسب.']};

EXPANDED_COPY['GPIO_LOAD_CURRENT']={title:['تيار الحمل المعلن يتجاوز حد طرف المتحكم','Declared load exceeds controller pin current limit','الحمل يتجاوز GPIO current limit'],reason:['مدى تيار الحمل المدخل يتجاوز حد الطرف الموثق. هذا حساب مشروط بصحة بيانات الحمل وليس قياسًا فعليًا.','The declared load-current range exceeds the documented pin limit. This is conditional on the load inputs, not a measurement.','حسب load current المدخل وحد الطرف الموثق، التيار أعلى من المسموح.'],effect:['قد يحدث تحميل زائد على الطرف؛ لا نقدر الحرارة أو التلف دون نموذج موثق.','The pin may be overloaded; temperature or damage is not calculated without a supported model.','ممكن overload؛ بدون تخمين درجة الحرارة أو التلف.'],action:['استخدم Driver ومصدرًا مناسبين، أو صحح بيانات الحمل بالدليل وأعد الفحص.','Use a suitable driver and supply, or correct the load inputs from evidence and revalidate.','أضف Driver وتغذية مناسبة وراجع البيانات.']};

EXPANDED_COPY['GPIO_POWER']={title:['مصدر تغذية GPIO غير مناسب','GPIO is not a suitable load supply','GPIO مش مصدر تغذية مناسب'],reason:['طرف تغذية الحمل موصول بطرف إشارة؛ قدرة خرج GPIO ليست قدرة مصدر تغذية.','A load supply terminal is connected to a signal GPIO; output drive capability is not supply capacity.','طرف VCC/VS موصول بـGPIO بدل power supply.'],effect:['قد يتجاوز تيار التشغيل أو البدء قدرة الطرف؛ لا نحسب تيارًا أو حرارة بلا بيانات موثقة.','Running or startup current may exceed pin capability; current and heat are not guessed without supported data.','ممكن overload؛ ما بنخمن startup/stall current.'],action:['انقل تغذية الحمل إلى مصدر منظم مناسب، واربط الأرضي عند الحاجة وتحقق من قدرة التيار.','Use a suitable regulated supply with documented current capacity and the required common ground.','استخدم external supply مناسب وتحقق من التيار والـGND.']};
EXPANDED_COPY['SERVO_TIMING']={title:['متوافق بشرط نبضات Servo صحيحة','Compatible with suitable servo-control pulses','متوافق بشرط Servo pulses صحيحة'],reason:['الطرف يستطيع إخراج الإشارة؛ يلزم مولد نبضات Servo مناسب وليس Hardware PWM بالضرورة.','The GPIO can drive a signal, but suitable servo pulses are required; hardware PWM is not mandatory.','GPIO مناسب للإشارة؛ بدها Servo pulses.'],effect:['التوصيلة لا تثبت جاهزية التشغيل أو صحة التوقيت.','Wiring alone does not establish operational readiness or correct timing.','التشبيك مش إثبات التشغيل.'],action:['استخدم توليد نبضات Servo المدعوم وتحقق من التوقيت والتغذية؛ لا يلزم إعداد يدوي للفحص الأساسي.','Use an appropriate servo pulse generator and verify timing and supply; ordinary wiring does not require manual mode selection.','ولّد Servo pulses صحيحة وتحقق من التغذية.']};
EXPANDED_COPY['DIRECT_RAIL']={title:['جهد 5V مناسب؛ تحقق من التغذية المباشرة','Nominal 5 V matches; direct rail conditions apply','5V مناسب اسميًا؛ انتبه للتغذية المباشرة'],reason:['طرف 5V هو خط تغذية منظم وليس VIN.','The 5 V terminal is the regulated power rail, not VIN.','5V هو power rail مش VIN.'],effect:['قد يحدث تعارض أو تغذية عكسية إذا اتصل مصدر آخر.','Another connected source can cause conflict or backfeeding.','مصدر ثاني ممكن يعمل backfeed.'],action:['تحقق من تنظيم 5V وعزل المصادر والقطبية وقدرة التيار، أو استخدم مدخل التغذية الموثق.','Verify regulation, source isolation, polarity and current capacity, or use the documented power input.','تحقق من 5V regulation والعزل والقطبية والتيار.']};

EXPANDED_COPY['FLEXIBLE_BUS']={title:['الطرف قابل لتعيين الوظيفة بشروط','Pin supports conditional peripheral routing','طرف بديل بشرط peripheral routing'],reason:['يمكن توجيه الإشارة عبر GPIO matrix في المتحكم الافتراضي؛ يلزم ضبط المسار والتوقيت المناسبين.','This virtual controller supports configurable signal routing; peripheral mapping, timing and electrical conditions must match.','ممكن استخدام routing بديل موثق؛ تحقق من التوقيت والشروط الكهربائية.'],effect:['لا يثبت التشبيك إعداد المتحكم أو جاهزية التشغيل.','Wiring does not establish firmware configuration or operational readiness.','التشبيك لا يثبت التشغيل.'],action:['استخدم إعداد الإشارة الموثق لهذا المتحكم وتحقق من الأطراف المحجوزة والسرعة.','Use the documented peripheral routing; verify reserved pins and timing restrictions.','تحقق من peripheral mapping والسرعة والأطراف المحجوزة.']};

EXPANDED_COPY['ADC2_CONDITION']={title:['قراءة ADC2 مشروطة بعدم تعارض Wi-Fi','ADC2 acquisition depends on Wi-Fi allocation','ADC2 يتعارض مع Wi-Fi'],reason:['أطراف ADC2 في ESP32 الكلاسيكي تشترك بموارد مع Wi-Fi.','Classic ESP32 ADC2 cannot be acquired while Wi-Fi uses the shared peripheral.','ADC2 يحتاج التحقق من Wi-Fi allocation.'],effect:['وجود ADC لا يثبت توفره وقت التشغيل.','An ADC-capable pin is not proof of runtime availability.','ADC capability مش إثبات runtime availability.'],action:['استخدم ADC1 مناسبًا إذا كان Wi-Fi مطلوبًا، وتحقق من مجال الجهد الفعلي.','Use a suitable ADC1 input when Wi-Fi is required; verify actual input voltage range.','اختَر ADC1 مناسبًا لو Wi-Fi مطلوب وراجع voltage range.']};

for(const [code,ar,en] of [["FUNCTION_MODE","وضع الاتصال لا يناسب التشبيك","Interface mode conflicts with wiring"],["LCD_RW","اتجاه القراءة والكتابة متعارض","LCD read/write direction conflict"]])EXPANDED_COPY[code!]={title:[ar!,en!,ar!],reason:["توصيل طرف اختيار الوظيفة يتعارض مع خطوط الإشارة المستخدمة.","The mode-select terminal conflicts with the connected signal roles.","اختيار الوظيفة لا يناسب الإشارات."],effect:["قد تفشل الوظيفة أو تتعارض مخارج الإشارة.","Operation may fail or driven outputs may contend.","الوظيفة غير متحققة."],action:["راجع طرف اختيار الوضع وخطوط الإشارة حسب الوثائق.","Correct the mode-select wiring according to the documented interface.","صحح طرف الوضع وخطوط الإشارة."]};

EXPANDED_COPY["DC_SOURCE"]={...EXPANDED_COPY["DC_ESTIMATE"]!,title:["طلب التيار المثالي من المصدر","Ideal source current demand","طلب تيار المصدر المشروط"]};

EXPANDED_COPY["PULLUP"]={...EXPANDED_COPY["I2C_PULLUP"]!,title:["مسار مقاومة رفع الإشارة غير مثبت","Signal pull-up path not established","مقاومة pull-up غير مثبتة"]};

EXPANDED_COPY["CONVERTER"]={...EXPANDED_COPY["FUNCTION_MODE"]!,title:["طلب تحويل جهد غير مدعوم","Unsupported converter voltage request","طلب جهد المحول غير مدعوم"],reason:["المحول الخافض لا يرفع الجهد؛ راجع مجال الدخل والخرج وظروف التنظيم.","A buck converter cannot boost voltage; input/output envelope and regulation conditions must be satisfied.","Buck ما برفع الجهد؛ راجع حدود الدخل والخرج."]};

EXPANDED_COPY["CONVERTER"]!.effect=["قد لا يتحقق جهد الخرج المطلوب؛ لا نعرض نقطة تشغيل غير ممكنة كأنها فعلية.","The requested output may not be achievable; an impossible operating point is not reported as real.","الخرج المطلوب قد يكون غير ممكن؛ الحساب مش إثبات تشغيل."];
EXPANDED_COPY["CONVERTER"]!.action=["اختر خرجًا ضمن مجال الخفض الموثق أو محولًا رافعًا مناسبًا؛ تحقق من التغذية والتيار والتبريد.","Choose a documented step-down target or a suitable boost converter, and verify supply, load current and cooling.","صحح target الخرج أو استخدم boost مناسب مع تحقق التيار والتبريد."];

for(const [code,ar,en] of [['INPUT_STATE','حالة دخل الزر المشروطة','Conditional switch input state'],['INPUT_FLOATING','دخل الزر بلا انحياز مثبت','Switch input has no established bias'],['DRIVER_SHORT','تعارض بين مخارج قيادة موصولة معًا','Conflicting driven outputs share a net'],['UART_BAUD','سرعات UART غير متطابقة','UART baud-rate mismatch'],['FIRMWARE_CONDITION','شرط تشغيل الإشارة','Signal configuration condition']])EXPANDED_COPY[code!]={title:[ar!,en!,ar!],reason:['الحكم حسب الشبكة وحالة التشغيل المعلومة فقط.','Analysis uses the connected graph and established operating state only.','حسب التشبيك والحالة المعلومة.'],effect:['قد لا تعمل الوظيفة كما هو مقصود؛ لا نفترض إعدادًا غير معلوم.','Function depends on the actual operating configuration; unknown settings are not assumed.','التشبيك وحده لا يثبت التشغيل.'],action:['راجع الشرط المحدد في تفاصيل التوصيلة وصححه ثم أعد الفحص.','Check the specific connection condition, correct it and revalidate.','صحح الشرط المذكور وأعد الفحص.']};

for(const [code,ar,en] of [['STATIC_CONTACT','حالة تلامس الريليه المحددة','Declared relay contact state'],['LCD_MODE','توافق توصيل شاشة بأربع بتات','Four-bit LCD wiring compatibility'],['LCD_READ_CONDITION','RW يحدد اتجاه القراءة','RW selects the read direction']])EXPANDED_COPY[code!]={...EXPANDED_COPY['FIRMWARE_CONDITION']!,title:[ar!,en!,ar!]};

for(const [code,ar,en] of [['DRIVER_CONDITION','حالة قيادة المخارج تحتاج تحققًا','Output drive state requires verification'],['UART_CONDITION','إعداد توقيت UART غير معلوم','UART timing configuration is unknown']])EXPANDED_COPY[code!]={...EXPANDED_COPY['FIRMWARE_CONDITION']!,title:[ar!,en!,ar!]};

for(const [code,ar,en] of [['LEARNED_FACT','معلومة موثقة أضيفت محليًا','Locally approved document-derived fact'],['LEARNED_OUTPUT_LIMIT','تجاوز حد تيار الخرج الموثق','Documented output-current limit exceeded']])EXPANDED_COPY[code!]={title:[ar!,en!,ar!],reason:['يستخدم الفحص معلومة معتمدة ذات مصدر ونسخة محددين.','The check uses an approved fact tied to a specific source revision.','معلومة معتمدة ومحددة النسخة.'],effect:['الحد المطلق ليس نقطة تشغيل موصى بها أو ضمان سلامة.','An absolute maximum is not a recommended operating point or a safety guarantee.','Absolute maximum مش تشغيل طبيعي.'],action:['راجع التفاصيل والمصدر وخفف تحميل الخرج أو استخدم واجهة مناسبة ثم أعد الفحص.','Inspect the evidence and reduce output loading or use a suitable interface, then revalidate.','خفف الحمل وراجع المصدر وأعد الفحص.']};

for(const code of ['DOCUMENTED_SUPPLY','DOCUMENTED_LOAD'])EXPANDED_COPY[code]={title:['مواصفات التغذية موثقة ضمن شروطها','Documented supply conditions','مواصفات supply موثقة'],reason:['تم اختيار نموذج افتراضي موثق ومراجعة الجهد والتيار ضمن شروط المصدر.','A documented virtual representative is selected; voltage/current are checked only under source conditions.','الـvirtual variant موثق؛ الشروط لازمة.'],effect:['توافق الجهد لا يثبت قدرة المصدر أو التشغيل الفعلي.','Voltage compatibility does not prove source capacity or operation.','توافق voltage مش إثبات تشغيل.'],action:['راجع الشروط وقدرة المصدر وأي معلومات تشغيل ناقصة.','Review source conditions, source capacity and remaining operating information.','راجع conditions وcurrent capacity.']};

EXPANDED_COPY['LEARNED_MODEL_GAP']={title:['نموذج الحمل المتصل غير مكتمل','Connected load model incomplete','نموذج load ناقص'],reason:['لا تكفي حدود القطعة وحدها لحساب الشبكة المتصلة بها.','A device rating alone does not model every connected branch.','المواصفات وحدها ما بتكفي لحساب الشبكة.'],effect:['لا نستنتج تيارًا أو حكمًا آمنًا من الحمل غير الممثل.','No current value or safe conclusion is inferred from unmodeled loads.','ما بنخمن current أو سلامة.'],action:['أكمل معلومات الحمل أو القياس والواجهات وأعد الفحص.','Complete load/measurement/interface information and revalidate.','أكمل معلومات load/measurement وأعد الفحص.']};

EXPANDED_COPY['COMMON_CATHODE_POLARITY']={title:['المشترك موصول بعكس نموذج المهبط المشترك','Common return conflicts with common-cathode model','COMMON مخالف للـcommon-cathode model'],reason:['هذا النموذج الافتراضي موثق كمهبط مشترك، لكن طرف المشترك موصول بالتغذية الموجبة.','The documented virtual device is common-cathode, but its common return is connected to the positive supply.','الـvirtual variant common-cathode؛ المشترك على positive supply.'],effect:['هذا لا يحقق القيادة الموجبة العادية للقنوات؛ لا يعني أننا قسنا جهدًا عكسيًا أو أثبتنا تلفًا.','Normal positive channel drive is not established; no reverse-voltage measurement or damage is inferred.','القيادة العادية مش متحققة؛ ما ادعينا قياس reverse voltage أو تلف.'],action:['انقل طرف المشترك إلى الأرضي المناسب، ثم أعد فحص القنوات وتحديد تيارها.','Move the common return to the appropriate ground; recheck channel polarity and current limiting.','انقلCOMMON إلىGND المناسب وافحصchannels/current limiting.']};

EXPANDED_COPY['STATIC_COMMUNICATION_LINE']={title:['خط الاتصال موصول بجهد ثابت','Communication line clamped to a constant rail','خط communication على جهد ثابت'],reason:['خط الاتصال يحتاج تغير الإشارة، لكن التوصيل يثبته على التغذية أو الأرضي.','The connected supply or ground clamps the communication line; it cannot carry the required changing signal.','الخط يحتاج changing signal؛ التوصيل يثبته على supply أوGND.'],effect:['لا تتحقق وظيفة الاتصال المطلوبة؛ مستويات الجهد تفحص بشكل مستقل.','The required communication waveform is not established; voltage compatibility is checked separately.','وظيفة communication مش متحققة؛ voltage له فحص مستقل.'],action:['أزل الربط المباشر بالسكة واختر طرف اتصال متوافق؛ لا تخلط مقاومة الرفع مع القصر المباشر.','Remove the direct rail connection and use a compatible signal pin; a pull-up resistor is not a direct short to the rail.','أزل الربط المباشر واستخدم signal pin مناسب؛ pull-up resistor مش short مباشر.']};

EXPANDED_COPY['REVIEWED_PROFILE_SCOPE']={title:['نطاق نموذج افتراضي موثق جزئيًا','Partially documented virtual profile scope','نطاق virtual profile موثق جزئياً'],reason:['النموذج الموثق محمل تلقائيًا وتعمل فحوصه المتاحة؛ معلومات التشغيل الأخرى لا تزال منفصلة.','The reviewed virtual profile is loaded automatically and its supported checks run. Other operating conditions remain separate.','الـreviewed profile محمل؛ فحوصه تعمل وباقي operating conditions منفصلة.'],effect:['صحة فحص الجهد أو الطرف لا تثبت جاهزية البرنامج أو كفاية التيار أو التشغيل المادي.','A supported voltage or pin check does not establish firmware readiness, current capacity or physical operation.','فحصvoltage أوpin لا يثبتfirmware/current capacity/physical operation.'],action:['راجع الملاحظة المحددة للتيار أو الحماية أو الإشارة، ولا تعد إدخال معلومة موجودة في النموذج.','Inspect the specific current, protection or signal condition; do not re-enter information already documented by the profile.','راجعcurrent/protection/signal المحدد؛ لا تعيد معلومة موجودة بالنموذج.']};

EXPANDED_COPY['LEARNED_REVERSE_LIMIT']={title:['تجاوز حد الجهد العكسي الموثق','Documented reverse-voltage limit exceeded','تجاوز reverse-voltage limit الموثق'],reason:['جهد المصدر المعلن عبر القطعة بعكس القطبية يتجاوز حد الإجهاد المطلق الموثق.','The declared source reverse-biases the device beyond its documented absolute stress limit.','الـsource reverse-bias يتجاوز absolute limit الموثق.'],effect:['لا نحسب تيار الانهيار أو ندعي حدوث تلف فعلي.','No breakdown current or physical damage is simulated.','لا breakdown-current أو damage simulation.'],action:['صحح القطبية واستخدم تحديد تيار مناسبًا، ثم أعد الفحص.','Correct polarity and use appropriate current limiting, then revalidate.','صحح polarity/current limiting وأعد الفحص.']};

for(const [code,en,ar] of [
['MODULE_REGULATOR_JUMPER','Regulator jumper conflicts with motor voltage','جمپر المنظم لا يناسب جهد المحرك'],['MODULE_BACKFEED','External supply conflicts with enabled regulator','التغذية الخارجية تتعارض مع المنظم المفعّل'],['MODULE_REGULATOR_MODEL','Documented regulator power path','مسار منظم موثق'],['MODULE_REGULATOR_CONDITION','Regulator headroom not established','هامش عمل المنظم غير متحقق'],['MODULE_POWER_PATH','Module power path incomplete','مسار تغذية الموديول غير مكتمل'],['MODULE_LOAD_GAP','Module load budget needs specific ratings','ميزانية الموديول تحتاج تصنيفات محددة'],['MODULE_TOPOLOGY','Documented module connections','وصلات الموديول الموثقة'],['MODULE_NOMINAL_SUPPLY','Supply differs from documented nominal voltage','التغذية تختلف عن القيمة الاسمية الموثقة'],['MODULE_INPUT_BOUND','Control-input bound, separate from coil current','حد تيار التحكم منفصل عن تيار الملف'],['MODULE_OUTPUT_SOURCE','Low-side output connected directly to supply','مخرج السحب للأرضي موصول مباشرة بالموجب'],['MODULE_WINDINGS','Documented virtual winding model','نموذج الملفات الافتراضي الموثق'],['MODULE_COIL_DC','Conditional steady coil-current calculation','حساب تيار ملف مستقر مشروط'],['MODULE_LOGIC_LEVEL','Supply and UART logic levels differ','مستوى التغذية يختلف عن منطق UART'],['MODULE_HEATER','Heater-driven sensor conditions','شروط الحساس ذي السخان']]) EXPANDED_COPY[code!]={title:[ar!,en!,ar!],reason:['فحص الموديول ضمن الدليل المحدد.','Module analysis under the selected source.','فحص module حسب الدليل.'],effect:['تسري الشروط والقيود الموضحة؛ هذا ليس محاكاة تشغيل.','Stated conditions apply; this is not operating simulation.','الشروط الموضحة مطلوبة، مش simulation.'],action:['صحح المسار أو استكمل المعطيات المحددة ثم أعد الفحص.','Correct the path or provide the specified missing information, then revalidate.','صحح المسار أو استكمل المعطيات ثم recheck.']};

EXPANDED_COPY['PROFILE_SCOPE']=EXPANDED_COPY['REVIEWED_PROFILE_SCOPE']!;

for(const [code,en,ar]of [['MODULE_MOTOR_MODEL','Documented motor winding','ملف محرك موثق'],['MODULE_MOTOR_POINTS','Motor operating points, not guaranteed current','نقاط تشغيل المحرك وليست تيارًا مضمونًا'],['MODULE_STALL_BUDGET','Conditional stalled-motor supply risk','مخاطرة تغذية مشروطة بتوقف المحرك']])EXPANDED_COPY[code!]={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:[ar!,en!,ar!]};

EXPANDED_COPY['MODULE_JUMPER_UNKNOWN']={...EXPANDED_COPY['MODULE_POWER_PATH']!,title:['وضع الجمپر غير محدد في النسخة المحفوظة','Jumper state unspecified in saved circuit','وضعjumper غير محدد']};

EXPANDED_COPY['SOURCE_CONDITION']={...EXPANDED_COPY['MODULE_POWER_PATH']!,title:['علاقة مصادر التغذية تحتاج تحققًا','Power-source relationship needs verification','علاقةpower sources تحتاج تحقق'],reason:['مجال التغذية والرجوع المشترك يحددان الحكم.','The supply domains and return topology determine the conclusion.','Supply domains وreturn topology يحددان الحكم.']};

for(const [code,en,ar]of [['MODULE_RADIO_MODEL','Documented ESP-01S module profile','نموذج ESP-01S الموثق'],['MODULE_RADIO_CAPACITY','Source does not meet module capacity recommendation','قدرة المصدر لا تحقق توصية الموديول']])EXPANDED_COPY[code!]={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:[ar!,en!,ar!]};

EXPANDED_COPY['MODULE_INPUT_RETURN']={...EXPANDED_COPY['MODULE_POWER_PATH']!,title:['حلقة دخل العازل تحتاج مرجع رجوع','Optocoupler input loop needs a return reference','حلقة optocoupler بدها مرجع رجوع']};

EXPANDED_COPY['GPIO_GROUP_CURRENT']={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:['طلب تيار المجموعة يتجاوز الحد عند التشغيل المتزامن','Conditional GPIO group-current limit exceeded','طلب GPIO group current يتجاوز الحد بشروطه']};

EXPANDED_COPY['GPIO_GROUP_ESTIMATE']={...EXPANDED_COPY['GPIO_GROUP_CURRENT']!,title:['حساب تيار مجموعة الأطراف بشروطه','Conditional GPIO group-current projection','حساب GPIO group current مشروط']};

EXPANDED_COPY['NRF_INPUT_SUPPLY_CONDITION']={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:['جهد إشارة nRF يغيّر شروط تغذيته','nRF input level changes permitted supply conditions','جهد nRF signal يغير supply conditions']};

EXPANDED_COPY['BUZZER_DC_MODEL']={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:['نموذج طنّان نشط بتغذية DC','Internally driven DC buzzer profile','نموذج active DC buzzer']};

for(const [code,en,ar]of [['MODULE_PHASE_MAPPING','Observed winding-to-driver mapping','تعيين الملفات إلى الدرايفر'],['MODULE_PHASE_COLLISION','Independent winding phases are joined','أطوار مستقلة موصولة معًا'],['MODULE_PHASE_RETURN','Winding driver return or clamp path incomplete','مسار رجوع الملفات أو التثبيت غير مكتمل'],['MODULE_PHASE_BUDGET','Conditional winding current envelope','غلاف تيار الملفات المشروط']])EXPANDED_COPY[code!]={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:[ar!,en!,ar!]};

for(const [code,en,ar]of [['BIPOLAR_MODEL','Documented bipolar winding','ملف ثنائي القطب موثق'],['BIPOLAR_PHASE_SHORT','Winding endpoints share one net','طرفا الملف بشبكة واحدة'],['BIPOLAR_DIRECT_DC','Unregulated fixed-voltage winding feed','تغذية الملف بجهد ثابت دون تنظيم تيار'],['BIPOLAR_PHASE_PAIR','Coil spans different driver bridges','ملف موصول بين جسرين مختلفين'],['BIPOLAR_DRIVER_CONDITION','Bipolar wiring with driver conditions','تشبيك ثنائي القطب بشروط الدرايفر']])EXPANDED_COPY[code!]={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:[ar!,en!,ar!]};

EXPANDED_COPY['BIPOLAR_INTERFACE']={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:['ملف المحرك على مدخل أوامر','Motor winding connected to a command input','Motor coil على command input']};


for(const [code,en,ar]of [['DRIVER_MODULE_MODEL','Documented current-regulated driver module','موديول درايفر موثق لتنظيم التيار'],['DRIVER_CURRENT_SETTING','Phase-current setting requires verification','ضبط تيار الطور يحتاج تحققًا']])EXPANDED_COPY[code!]={...EXPANDED_COPY['MODULE_TOPOLOGY']!,title:[ar!,en!,ar!]};

EXPANDED_COPY['UART_CONFIGURATION_MATCH']={...EXPANDED_COPY['UART_CONDITION']!,title:['سرعات UART المعلنة متطابقة','Declared UART baud rates match','Declared UART rates متطابقة']};

for(const [code,en,ar]of [['LEARNED_TIMING_LIMIT','Declared clock exceeds reviewed interface timing','التردد المعلن يتجاوز توقيت الواجهة الموثق'],['LEARNED_TIMING_CONDITION','Reviewed interface timing with operating conditions','توقيت واجهة موثق بشروط التشغيل']])EXPANDED_COPY[code!]={...EXPANDED_COPY['LEARNED_FACT']!,title:[ar!,en!,ar!]};
