export function inferElectricalTopic(question: string) {
    const q = question.normalize('NFKC').toLowerCase();
    for (const [pattern, topic] of [
        [/i2c|sda|scl/, 'i2c'], [/uart|\btx\b|\brx\b/, 'uart'], [/\bspi\b|mosi|miso|sck/, 'spi'],
        [/pwm|سيرفو|servo/, 'pwm'], [/adc|analog|تناظري|انالوج/, 'adc'],
        [/gnd|ground|أرض|ارض|تأريض/, 'ground'], [/volt|power|supply|جهد|تغذي|بطاري|مصدر/, 'supply'],
        [/protect|diode|حماي|دايود|فيوز/, 'protection'], [/اختب|أختب|test|code|كود/, 'test'],
        [/wrong|trouble|error|غلط|مش شغال|مشكلة|أصلح|اصلح/, 'troubleshooting'],
    ] as const)
        if (pattern.test(q))
            return topic;
    return 'gpio' as const;
}
