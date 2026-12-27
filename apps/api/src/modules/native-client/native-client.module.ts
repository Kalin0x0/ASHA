import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { WatermarksModule } from '../watermarks/watermarks.module';
import { NativeClientController } from './native-client.controller';
import { NativeClientService } from './native-client.service';

@Module({
  imports: [SessionsModule, WatermarksModule],
  controllers: [NativeClientController],
  providers: [NativeClientService],
})
export class NativeClientModule {}
