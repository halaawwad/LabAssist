import type { CircuitData } from "@/lib/lab/types";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import type {
  ElectricalAnalysisConditions,
  WiringLanguage,
} from "../../../../../shared/contracts/circuit-advisory";
const FUNCTIONS = [
  ["gpio-input", "إدخال رقمي", "Digital input"],
  ["gpio-output", "تشغيل / إطفاء", "Digital on/off"],
  ["adc", "قراءة تناظرية ADC", "Analog ADC input"],
  ["pwm", "Hardware PWM", "Hardware PWM"],
  ["software-pwm", "Software PWM", "Software PWM"],
  ["servo-control", "نبضات تحكم Servo", "Servo control pulses"],
  ["i2c-sda", "I2C SDA", "I2C SDA"],
  ["i2c-scl", "I2C SCL", "I2C SCL"],
  ["spi-mosi", "SPI MOSI", "SPI MOSI"],
  ["spi-miso", "SPI MISO", "SPI MISO"],
  ["spi-sck", "SPI SCK", "SPI SCK"],
  ["spi-cs", "SPI CS", "SPI CS"],
  ["uart-tx", "UART TX", "UART TX"],
  ["uart-rx", "UART RX", "UART RX"],
] as const;
export function OperatingModesPanel({
  data,
  value,
  onChange,
  language,
}: {
  data: CircuitData;
  value: ElectricalAnalysisConditions;
  onChange: (next: ElectricalAnalysisConditions) => void;
  language: WiringLanguage;
}) {
  const ar = language !== "en";
  const boards = data.parts.filter((p) =>
    ["arduino-uno", "arduino-nano", "arduino-mega", "esp32", "esp8266", "raspberry-pi-4"].includes(
      p.type,
    ),
  );
  return (
    <div className="lab-operating-modes">
      <p>
        {ar
          ? "يستنتج المحرك الوظائف من التشبيك تلقائيًا. استخدم هذه الخيارات فقط لتجاوز الاستنتاج أو توضيح إعداد مختلف؛ ليست كودًا أو إثباتًا لتغذية فعلية."
          : "Functions are inferred automatically from wiring. Use these optional overrides for a different intended configuration; they are not firmware or proof of physical power."}
      </p>
      {!boards.length && (
        <p>
          {ar ? "أضف متحكمًا لتحديد وظائفه." : "Add a controller to declare its operating modes."}
        </p>
      )}
      {boards.map((board) => {
        const pins =
          CATALOG_MAP[board.type]?.pins.filter(
            (pin, index) =>
              !["power", "ground"].includes(pin.kind) &&
              data.wires.some(
                (w) =>
                  (w.from.partId === board.id && w.from.pin === index) ||
                  (w.to.partId === board.id && w.to.pin === index),
              ),
          ) || [];
        return (
          <fieldset key={board.id}>
            <legend>
              {CATALOG_MAP[board.type]?.name} · {board.id}
            </legend>
            {["arduino-uno", "arduino-nano", "arduino-mega"].includes(board.type) && (
              <label>
                <span>{ar ? "تغذية اللوحة في النموذج الافتراضي" : "Virtual board power"}</span>
                <select
                  aria-label={`${board.id} board power mode`}
                  value={value.boardPowerModes?.[board.id] ?? ""}
                  onChange={(event) => {
                    const modes = { ...value.boardPowerModes };
                    const mode = event.target.value;
                    if (mode) modes[board.id] = mode as "usb" | "external" | "off" | "unknown";
                    else delete modes[board.id];
                    onChange({ ...value, boardPowerModes: modes });
                  }}
                >
                  <option value="">
                    {ar
                      ? "تلقائي: USB افتراضي إن لم توجد تغذية خارجية"
                      : "Automatic: virtual USB unless externally powered"}
                  </option>
                  <option value="usb">
                    {ar
                      ? "USB افتراضي 5V - قدرة التيار غير معروفة"
                      : "Virtual USB 5V - current capacity unknown"}
                  </option>
                  <option value="external">
                    {ar
                      ? "تغذية خارجية فقط - تتطلب توصيل المصدر"
                      : "External supply only - source wiring required"}
                  </option>
                  <option value="off">{ar ? "غير موصولة بالطاقة" : "Unpowered"}</option>
                  <option value="unknown">
                    {ar ? "التغذية غير معروفة - لا تفترض USB" : "Unknown power - do not assume USB"}
                  </option>
                </select>
              </label>
            )}
            {pins.map((pin) => (
              <label key={pin.name}>
                <span>{pin.name}</span>
                <select
                  aria-label={`${board.id}:${pin.name} function`}
                  value={value.pinFunctions?.[board.id]?.[pin.name] ?? ""}
                  onChange={(event) => {
                    const functions = {
                      ...value.pinFunctions,
                      [board.id]: { ...value.pinFunctions?.[board.id] },
                    };
                    if (event.target.value) functions[board.id]![pin.name] = event.target.value;
                    else delete functions[board.id]![pin.name];
                    onChange({ ...value, pinFunctions: functions });
                  }}
                >
                  <option value="">{ar ? "تلقائي حسب التشبيك" : "Automatic from wiring"}</option>
                  {FUNCTIONS.map(([id, arabic, english]) => (
                    <option key={id} value={id}>
                      {ar ? arabic : english}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {["arduino-uno", "arduino-nano", "arduino-mega"].includes(board.type) && (
              <label className="lab-library-choice">
                <input
                  type="checkbox"
                  aria-label={`${board.id} Arduino Servo AVR 1.2.2`}
                  checked={
                    value.firmwareLibraries?.[board.id]?.includes("arduino-servo-avr-1.2.2") ??
                    false
                  }
                  onChange={(e) =>
                    onChange({
                      ...value,
                      firmwareLibraries: {
                        ...value.firmwareLibraries,
                        [board.id]: e.target.checked ? ["arduino-servo-avr-1.2.2"] : [],
                      },
                    })
                  }
                />
                {ar ? "أستخدم Arduino Servo AVR 1.2.2" : "Using Arduino Servo AVR 1.2.2"}
              </label>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
