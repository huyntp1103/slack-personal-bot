'use strict';

const { startEvery, clearNotificationsEveryMinutes, DEFAULT_CLEAR_NOTIFICATIONS_MINUTES } = require('../src/scheduler');

describe('clearNotificationsEveryMinutes', () => {
  test.each([[undefined], [''], ['  '], ['abc'], ['-5'], ['1.5']])('%p → default 60', raw => {
    expect(clearNotificationsEveryMinutes(raw)).toBe(DEFAULT_CLEAR_NOTIFICATIONS_MINUTES);
    expect(DEFAULT_CLEAR_NOTIFICATIONS_MINUTES).toBe(60);
  });
  test.each([['0'], ['off'], ['OFF'], [' false '], ['no']])('%p → off (null)', raw => {
    expect(clearNotificationsEveryMinutes(raw)).toBeNull();
  });
  test.each([['30', 30], [' 120 ', 120], ['1', 1]])('%p → %p', (raw, expected) => {
    expect(clearNotificationsEveryMinutes(raw)).toBe(expected);
  });
  test('reads CLEAR_NOTIFICATIONS_EVERY_MINUTES by default', () => {
    const saved = process.env.CLEAR_NOTIFICATIONS_EVERY_MINUTES;
    process.env.CLEAR_NOTIFICATIONS_EVERY_MINUTES = '15';
    try {
      expect(clearNotificationsEveryMinutes()).toBe(15);
    } finally {
      if (saved === undefined) delete process.env.CLEAR_NOTIFICATIONS_EVERY_MINUTES; else process.env.CLEAR_NOTIFICATIONS_EVERY_MINUTES = saved;
    }
  });
});

describe('startEvery', () => {
  let logSpy, errSpy;
  beforeEach(() => {
    jest.useFakeTimers();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    logSpy.mockRestore();
    errSpy.mockRestore();
  });

  test('runs every interval, not right away, until stopped', async () => {
    const onTick = jest.fn().mockResolvedValue();
    const { stop } = startEvery(60_000, onTick, 'test');
    expect(onTick).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(onTick).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(onTick).toHaveBeenCalledTimes(3);
    stop();
    await jest.advanceTimersByTimeAsync(600_000);
    expect(onTick).toHaveBeenCalledTimes(3);
  });

  test('skips a tick while the previous run is still going', async () => {
    let finish;
    const onTick = jest.fn(() => new Promise(r => { finish = r; }));
    const { stop } = startEvery(1000, onTick, 'test');
    await jest.advanceTimersByTimeAsync(3000);
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith('[test] previous run still going — skipping this one');
    finish();
    await jest.advanceTimersByTimeAsync(1000);
    expect(onTick).toHaveBeenCalledTimes(2);
    stop();
  });

  test('an error is logged and the schedule keeps going', async () => {
    const onTick = jest.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue();
    const { stop } = startEvery(1000, onTick, 'test');
    await jest.advanceTimersByTimeAsync(2000);
    expect(errSpy).toHaveBeenCalledWith('[test] scheduled run failed:', 'boom');
    expect(onTick).toHaveBeenCalledTimes(2);
    stop();
  });
});
