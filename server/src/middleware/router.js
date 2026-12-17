import { Router as ExpressRouter } from 'express';

// Express 4 does not forward rejected async handlers to error middleware.
export function Router() {
  const router = ExpressRouter();
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const register = router[method].bind(router);
    router[method] = (path, ...handlers) => register(path, ...handlers.map(handler =>
      (req, res, next) => Promise.resolve().then(() => handler(req, res, next)).catch(next)));
  }
  return router;
}
