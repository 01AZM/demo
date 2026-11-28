declare const jest: any;

export const createRedisMock = () => {
  const makeMockFn = (resolvedVal: any) => {
    if (typeof jest !== 'undefined' && typeof jest.fn === 'function') {
      return jest.fn().mockResolvedValue(resolvedVal);
    }
    const mock: any = () => Promise.resolve(resolvedVal);
    mock.mockResolvedValue = (val: any) => () => Promise.resolve(val);
    return mock;
  };

  return {
    get: makeMockFn(null),
    set: makeMockFn('OK'),
    del: makeMockFn(1),
    incr: makeMockFn(1),
    expire: makeMockFn(1),
    ttl: makeMockFn(3600),
    setex: makeMockFn('OK'),
  };
};

