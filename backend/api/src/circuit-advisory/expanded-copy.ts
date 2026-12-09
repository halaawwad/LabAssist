type Text = [string, string, string];
export const EXPANDED_COPY: Record<
  string,
  { title: Text; reason: Text; effect: Text; action: Text }
> = {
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
