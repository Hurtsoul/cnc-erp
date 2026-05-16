import { Controller, Get, Post, Put, Delete, Body, Param } from '@nestjs/common';
import { MachineService } from './machine.service';

@Controller('machines')
export class MachineController {
  constructor(private readonly machineService: MachineService) {}

  @Get()
  async getMachines() {
    return await this.machineService.getMachines();
  }

  @Get(':id')
  async getMachine(@Param('id') id: string) {
    return await this.machineService.getMachineById(parseInt(id));
  }

  @Post()
  async createMachine(
    @Body() body: {
      name: string;
      machine_no: string;
      description?: string;
    }
  ) {
    return await this.machineService.createMachine(body);
  }

  @Put(':id')
  async updateMachine(
    @Param('id') id: string,
    @Body() body: {
      name?: string;
      status?: string;
      description?: string;
    }
  ) {
    return await this.machineService.updateMachine(parseInt(id), body);
  }

  @Delete(':id')
  async deleteMachine(@Param('id') id: string) {
    return await this.machineService.deleteMachine(parseInt(id));
  }
}
