import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { CreateRolDto } from './dto/create-rol.dto.js';
import { UpdateRolDto } from './dto/update-rol.dto.js';
import { Rol } from './entities/rol.entity.js';

// Restricciones de PostgreSQL -> 409 con mensaje claro (en vez de 500)
function conflicto(e: unknown): never {
  const codigo =
    e instanceof QueryFailedError
      ? (e.driverError as { code?: string }).code
      : undefined;
  if (codigo === '23505')
    throw new ConflictException('Ya existe un rol con ese nombre');
  if (codigo === '23503')
    throw new ConflictException('El rol está asignado a uno o más usuarios');
  throw e;
}

@Injectable()
export class RolService {
  constructor(@InjectRepository(Rol) private readonly repo: Repository<Rol>) {}

  create(dto: CreateRolDto) {
    return this.repo.save(this.repo.create(dto)).catch(conflicto);
  }

  findAll() {
    return this.repo.find({ order: { nombre: 'ASC' } });
  }

  async findOne(id: string) {
    const rol = await this.repo.findOneBy({ id_rol: id });
    if (!rol) throw new NotFoundException(`Rol ${id} no encontrado`);
    return rol;
  }

  async update(id: string, dto: UpdateRolDto) {
    const rol = await this.findOne(id);
    return this.repo.save(this.repo.merge(rol, dto)).catch(conflicto);
  }

  async remove(id: string) {
    const rol = await this.findOne(id);
    await this.repo.remove(rol).catch(conflicto);
    return { mensaje: `Rol ${id} eliminado` };
  }
}
