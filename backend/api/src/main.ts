import "reflect-metadata";
import "./config/environment";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { validateEnvironment } from "./config/validate-environment";
import { startCommunicationRealtime } from './communication/communication-realtime';
import { Database } from './database/database.service';
import { AuthService } from './auth/services/auth.service';
async function main() {
  const settings = validateEnvironment(process.env);
  const app = configureApp(
    await NestFactory.create(AppModule, { logger: ["error", "warn", "log"] }),
    { origins: settings.corsOrigins },
  );
  app.enableShutdownHooks();
  const realtime = startCommunicationRealtime(app.getHttpServer(), app.get(Database), app.get(AuthService));
  app.getHttpServer().once('close', () => realtime.close());
  await app.listen(settings.port, "0.0.0.0");
}
void main();
