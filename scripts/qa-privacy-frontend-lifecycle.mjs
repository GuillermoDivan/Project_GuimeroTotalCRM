// Live API objects only. No Angular/Vitest imports, OS discovery, launch or filesystem effects in this module.
import { frontendCheck as check, FrontendDiagnosticCapture } from './qa-privacy-frontend-contract.mjs';

function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
async function bounded(promise, timeoutMs, code) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(code)), timeoutMs); })]); }
  finally { clearTimeout(timer); }
}
function observeOwnedMethod(object, key, wrap) {
  const own = Object.getOwnPropertyDescriptor(object, key); let descriptor = own, prototype = Object.getPrototypeOf(object), depth = 0;
  while (!descriptor && prototype && depth++ < 16) { descriptor = Object.getOwnPropertyDescriptor(prototype, key); prototype = Object.getPrototypeOf(prototype); }
  check(descriptor && 'value' in descriptor && typeof descriptor.value === 'function', 'PRIVACY_FRONTEND_METHOD_CONTRACT');
  const original = descriptor.value, observed = wrap(original);
  Object.defineProperty(object, key, own ? { ...own, value: observed }
    : { value: observed, writable: descriptor.writable, enumerable: descriptor.enumerable, configurable: true });
  return {
    intact: () => Object.getOwnPropertyDescriptor(object, key)?.value === observed,
    restore() {
      check(Object.getOwnPropertyDescriptor(object, key)?.value === observed, 'PRIVACY_FRONTEND_METHOD_CHANGED');
      if (own) Object.defineProperty(object, key, own); else check(delete object[key], 'PRIVACY_FRONTEND_METHOD_RESTORE');
    },
  };
}
export class FrontendBuilderLifetime {
  constructor() {
    this.started = false; this.sealed = false; this.iteratorClosed = false; this.iteratorFailed = false;
    this.outputs = 0; this.outputFailed = false; this.terminalSuccess = false; this.loggerErrors = 0;
    this.jobClosed = false; this.jobFailed = false; this.jobOutputs = 0; this.instances = [];
    this.finished = deferred(); this.jobFinished = deferred(); this.jobEntered = deferred(); this.closeVerified = false;
    this.vitestLoggerOriginal = new FrontendDiagnosticCapture(1048576); // Arguments/cause/headers retained in RAM, never serialized.
  }
  bindVitest(instance) {
    check(this.started && !this.iteratorClosed && instance && typeof instance.close === 'function' && !this.instances.some(row => row.instance === instance), 'PRIVACY_FRONTEND_VITEST_BINDING');
    const record = { instance, requested: false, settled: false, failed: false, loggerFailed: false, closeLoggerFailed: false,
      finished: deferred(), promise: null, logger: null, closeHook: null, loggerHook: null };
    this.instances.push(record);
    try {
    record.closeHook = observeOwnedMethod(instance, 'close', original => (...args) => {
      if (!record.promise) {
        record.requested = true;
        record.promise = Promise.resolve().then(() => original.apply(instance, args)).then(value => {
          record.settled = true; record.finished.resolve(); return value;
        }, error => { record.failed = true; record.finished.resolve(); throw error; });
        record.promise.catch(() => {}); // Observe rejection even when Architect unsubscribes/absorbs teardown errors.
      }
      return record.promise;
    });
    const lifetime = this; record.logger = instance.logger;
    check(record.logger && typeof record.logger.error === 'function', 'PRIVACY_FRONTEND_VITEST_LOGGER_BINDING');
    record.loggerHook = observeOwnedMethod(record.logger, 'error', original => function(...args) {
      // Capture all ORIGINAL arguments before native formatting/forwarding, including non-enumerable Error properties.
      try { lifetime.vitestLoggerOriginal.value(args); } catch { lifetime.vitestLoggerOriginal.invalid = true; }
      record.loggerFailed = true; if (record.requested) record.closeLoggerFailed = true;
      lifetime.logger('error'); lifetime.closeVerified = false;
      return Reflect.apply(original, this, args); // Preserve receiver, argument identities, return and thrown exception; output stays in the worker's RAM transport.
    });
    } catch (error) { record.failed = true; this.closeVerified = false; throw error; }
  }
  wrapExecute(execute) {
    return (...args) => {
      this.jobEntered.resolve(); // Actual createBuilder handler entry: its inbound STOP listener is already installed.
      if (this.sealed) {
        // Architect createBuilder applies defaultIfEmpty({success:false}) to a completed empty producer.
        // Stay silent until its subscription is torn down by stop, instead of manufacturing a failed output.
        const closed = deferred();
        return { [Symbol.asyncIterator]() { return this; }, next: () => closed.promise,
          return: async () => { const result = { done: true, value: undefined }; closed.resolve(result); return result; } };
      }
      check(!this.started, 'PRIVACY_FRONTEND_DUPLICATE_BUILDER'); this.started = true;
      if (args[1]?.logger) {
        const context = args[1], logger = context.logger;
        const observedLogger = new Proxy(logger, { get: (target, key) => {
          const value = Reflect.get(target, key, target);
          if ((key === 'error' || key === 'fatal') && typeof value === 'function') return (...values) => { this.logger(key); return value.apply(target, values); };
          return typeof value === 'function' ? value.bind(target) : value;
        } });
        args[1] = new Proxy(context, { get(target, key) { return key === 'logger' ? observedLogger : Reflect.get(target, key, target); } });
      }
      const iterator = execute(...args)[Symbol.asyncIterator]();
      const observe = result => {
        if (result.done) { this.iteratorClosed = true; this.finished.resolve(); }
        else { this.outputs++; this.terminalSuccess = result.value?.success === true; if (!this.terminalSuccess) this.outputFailed = true; }
        return result;
      };
      const fail = error => { this.iteratorFailed = true; this.iteratorClosed = true; this.finished.resolve(); throw error; };
      let returning;
      return {
        [Symbol.asyncIterator]() { return this; },
        next: async (...values) => { try { return observe(await iterator.next(...values)); } catch (error) { return fail(error); } },
        return: () => returning ??= (async () => {
          if (this.iteratorClosed) return { done: true, value: undefined };
          try {
            let result = observe(await (iterator.return ? iterator.return() : { done: true, value: undefined }));
            // Async generator disposal can yield a late {success:false}. Consume until its ACTUAL terminal result.
            while (!result.done) result = observe(await iterator.next());
            return { done: true, value: undefined };
          } catch (error) { return fail(error); }
        })(),
      };
    };
  }
  observeJob(output) {
    return output.subscribe({
      next: value => { this.jobOutputs++; if (value?.success !== true) this.outputFailed = true; },
      error: () => { this.jobFailed = true; this.jobClosed = true; this.jobFinished.resolve(); },
      complete: () => { this.jobClosed = true; this.jobFinished.resolve(); },
    });
  }
  async awaitStopReady(timeoutMs = 15000) {
    // scheduleTarget can return while the job is queued; STOP is a non-replayed Subject message then.
    // A pre-entry terminal (including error) also releases this wait, without clearing its sticky failure.
    await bounded(Promise.race([this.jobEntered.promise, this.jobFinished.promise]), timeoutMs, 'PRIVACY_FRONTEND_JOB_STOP_NOT_READY');
  }
  logger(level) { if (level === 'error' || level === 'fatal') this.loggerErrors++; }
  seal() {
    this.sealed = true;
    if (!this.started) { this.iteratorClosed = true; this.finished.resolve(); }
  }
  async awaitClosed(timeoutMs = 15000) {
    try {
      await bounded((async () => {
        await this.finished.promise; await this.jobFinished.promise;
        for (const record of this.instances) {
          await record.finished.promise;
          check(record.requested && record.settled && !record.failed && !record.loggerFailed && !this.vitestLoggerOriginal.invalid
            && record.instance.logger === record.logger && record.closeHook?.intact() && record.loggerHook?.intact(), 'PRIVACY_FRONTEND_VITEST_DISPOSAL_FAILED');
        }
      })(), timeoutMs, 'PRIVACY_FRONTEND_DISPOSAL_UNCONFIRMED');
      this.closeVerified = true;
    } catch (error) { this.closeVerified = false; throw error; }
    return this.snapshot();
  }
  snapshot() {
    return { closeVerified: this.closeVerified, started: this.started, iteratorClosed: this.iteratorClosed, jobClosed: this.jobClosed,
      outputs: this.outputs, jobOutputs: this.jobOutputs, vitestCreated: this.instances.length,
      vitestClosed: this.instances.filter(record => record.settled && !record.failed && !record.loggerFailed).length,
      disposalFailed: this.instances.some(record => record.failed || record.closeLoggerFailed), producerFailed: this.iteratorFailed || this.jobFailed || this.outputFailed,
      loggerErrors: this.loggerErrors, terminalSuccess: this.terminalSuccess };
  }
  diagnosticsClean(values) { return this.vitestLoggerOriginal.clean(values, false); }
  restore() {
    let failed = false;
    for (const record of this.instances) for (const hook of [record.loggerHook, record.closeHook]) try { hook?.restore(); }
    catch { record.failed = true; this.closeVerified = false; failed = true; }
    check(!failed, 'PRIVACY_FRONTEND_METHOD_RESTORE');
  }
}

// Worker-owned exception identity, not a message match or permission to forgive producer/logger/disposal failures.
export class FrontendFailureInjection {
  #error = new Error('PRIVACY_FRONTEND_INJECTED_BUILDER_FAILURE');
  #raised = false;
  #observed = false;
  get observed() { return this.#observed; }
  raise() {
    check(!this.#raised, 'PRIVACY_FRONTEND_DUPLICATE_INJECTION');
    this.#raised = true; throw this.#error;
  }
  consume(error) {
    if (!this.#raised || this.#observed || error !== this.#error) return false;
    this.#observed = true; return true;
  }
}

export class FrontendReservationOwner {
  constructor() {
    this.handle = null; this.identity = null; this.created = false; this.conflict = false;
    this.fdClosed = false; this.removalVerified = false; this.retainedOrUncertain = false; this.closing = null;
  }
  async acquire(openFile, file) {
    try {
      this.handle = await openFile(file, 'wx'); // Capture ownership at creation-return BEFORE the next await.
      this.created = true;
      const identity = await this.handle.stat();
      check(identity && ['dev', 'ino'].every(key => typeof identity[key] === 'bigint' || typeof identity[key] === 'number' && Number.isFinite(identity[key])), 'PRIVACY_FRONTEND_RESERVATION_IDENTITY');
      this.identity = identity; return this.handle;
    } catch (error) {
      if (this.handle) { this.retainedOrUncertain = true; try { await this.close(); } catch { /* Keep the original failure and uncertain close. */ } }
      else this.conflict = error?.code === 'EEXIST';
      throw error;
    }
  }
  close() {
    if (!this.handle) return Promise.resolve();
    return this.closing ??= Promise.resolve().then(() => this.handle.close()).then(() => { this.fdClosed = true; });
  }
  async release(canRemove, removeKnownIdentity) {
    if (!this.handle) return; // EEXIST: no owned FD and no permission to touch the foreign reservation.
    this.retainedOrUncertain = true;
    try {
      check(this.identity && canRemove, 'PRIVACY_FRONTEND_RESERVATION_RETAINED');
      await removeKnownIdentity({ close: () => this.close() }, this.identity);
      this.removalVerified = true; this.retainedOrUncertain = false;
    } finally { await this.close(); }
  }
  snapshot() { return { created: this.created, conflict: this.conflict, identityKnown: !!this.identity, fdClosed: this.fdClosed,
    removalVerified: this.removalVerified, retainedOrUncertain: this.retainedOrUncertain }; }
}
