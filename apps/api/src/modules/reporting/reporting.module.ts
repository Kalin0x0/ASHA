import { Module } from '@nestjs/common';
import { MetricSamplerService } from './metric-sampler.service';
import { ReportingController } from './reporting.controller';
import { ReportingService } from './reporting.service';

@Module({
  controllers: [ReportingController],
  providers: [ReportingService, MetricSamplerService],
})
export class ReportingModule {}
