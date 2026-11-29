export class WorkerEntrypoint<TEnv = unknown> {
  protected env: TEnv;
  protected ctx: ExecutionContext;

  constructor(ctx: ExecutionContext, env: TEnv) {
    this.ctx = ctx;
    this.env = env;
  }
}
