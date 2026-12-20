import { Module } from '@nestjs/common';
import { ProvidersModule } from '../providers/providers.module';
import { ServerUsageService } from './server-usage.service';
import { ServersController } from './servers.controller';
import { ServersService } from './servers.service';

@Module({
  imports: [ProvidersModule],
  controllers: [ServersController],
  providers: [ServersService, ServerUsageService],
  exports: [ServersService],
})
export class ServersModule {}
