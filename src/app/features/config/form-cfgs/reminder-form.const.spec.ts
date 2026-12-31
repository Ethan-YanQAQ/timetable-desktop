import { REMINDER_FORM_CFG } from './reminder-form.const';

describe('REMINDER_FORM_CFG', () => {
  it('offers an audible reminder style and duration', () => {
    const fields = REMINDER_FORM_CFG.items ?? [];
    const sound = fields.find((field) => field.key === 'alarmSound');
    const duration = fields.find((field) => field.key === 'alarmDuration');
    const soundOptions =
      (sound?.templateOptions?.options as { value: string | null }[] | undefined) ?? [];

    expect(sound?.type).toBe('select');
    expect(soundOptions.length).toBeGreaterThan(0);
    expect(soundOptions.every((option) => option.value !== null)).toBeTrue();
    expect(duration?.type).toBe('duration');
    expect(duration?.templateOptions?.required).toBeTrue();
    expect(duration?.templateOptions?.isAllowSeconds).toBeTrue();
  });
});
