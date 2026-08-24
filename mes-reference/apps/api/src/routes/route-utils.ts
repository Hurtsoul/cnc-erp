import type { Express, Request, Response } from "express";

export type RouteAction = {
  method: "post" | "get";
  path: string;
  action: string;
  description: string;
};

export type ModuleRouteConfig = {
  basePath: string;
  resourceName: string;
  description: string;
  sampleItem: Record<string, unknown>;
  actions?: RouteAction[];
};

function sendPlaceholder(response: Response, payload: Record<string, unknown>) {
  response.json({
    ok: true,
    mode: "route-skeleton",
    ...payload
  });
}

export function registerModuleRoutes(app: Express, config: ModuleRouteConfig) {
  app.get(config.basePath, (_request: Request, response: Response) => {
    sendPlaceholder(response, {
      resource: config.resourceName,
      description: config.description,
      items: [config.sampleItem],
      pagination: {
        page: 1,
        pageSize: 20,
        total: 1
      }
    });
  });

  app.post(config.basePath, (request: Request, response: Response) => {
    response.status(201).json({
      ok: true,
      mode: "route-skeleton",
      resource: config.resourceName,
      action: "create",
      received: request.body
    });
  });

  for (const routeAction of config.actions ?? []) {
    const handler = (request: Request, response: Response) => {
      const status = routeAction.method === "post" ? 202 : 200;
      response.status(status).json({
        ok: true,
        mode: "route-skeleton",
        resource: config.resourceName,
        action: routeAction.action,
        description: routeAction.description,
        params: request.params,
        query: request.query,
        received: request.body
      });
    };

    const path = `${config.basePath}${routeAction.path}`;
    if (routeAction.method === "post") {
      app.post(path, handler);
    } else {
      app.get(path, handler);
    }
  }

  app.get(`${config.basePath}/:id`, (request: Request, response: Response) => {
    sendPlaceholder(response, {
      resource: config.resourceName,
      id: request.params.id,
      item: {
        ...config.sampleItem,
        id: request.params.id
      }
    });
  });

  app.patch(`${config.basePath}/:id`, (request: Request, response: Response) => {
    sendPlaceholder(response, {
      resource: config.resourceName,
      id: request.params.id,
      action: "update",
      received: request.body
    });
  });
}
