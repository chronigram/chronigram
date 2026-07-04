import { Route } from "react-router";

import { NotFoundPage } from "./NotFoundPage";

export const notFoundRoutes = <Route path="*" element={<NotFoundPage />} />;
