import { jest, describe, beforeEach, it, expect } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FindManyOptions, QueryFailedError } from 'typeorm';
import { Rol } from './entities/rol.entity.js';
import { CreateRolDto } from './dto/create-rol.dto.js';
import { UpdateRolDto } from './dto/update-rol.dto.js';
import { RolService } from './rol.service.js';

// Repositorio simulado: solo los métodos que RolService usa de TypeORM
const crearRepoMock = () => ({
  create: jest.fn<(dto: CreateRolDto) => Rol>(),
  save: jest.fn<(rol: Rol) => Promise<Rol>>(),
  find: jest.fn<(opciones: FindManyOptions<Rol>) => Promise<Rol[]>>(),
  findOneBy: jest.fn<(where: Partial<Rol>) => Promise<Rol | null>>(),
  merge: jest.fn<(rol: Rol, dto: UpdateRolDto) => Rol>(),
  remove: jest.fn<(rol: Rol) => Promise<Rol>>(),
});

// Error tal como lo lanza TypeORM cuando PostgreSQL rechaza una restricción
const errorPg = (code: string) =>
  new QueryFailedError('SQL', [], Object.assign(new Error('pg'), { code }));

describe('RolService', () => {
  let service: RolService;
  let repo: ReturnType<typeof crearRepoMock>;

  const rol = {
    id_rol: '550e8400-e29b-41d4-a716-446655440000',
    nombre: 'BIBLIOTECARIO',
    descripcion: 'Gestiona préstamos',
    estado: true,
  } satisfies Rol;

  const dto: CreateRolDto = {
    nombre: 'BIBLIOTECARIO',
    descripcion: 'Gestiona préstamos',
  };

  beforeEach(async () => {
    repo = crearRepoMock(); // mocks nuevos en cada caso: sin contaminación entre pruebas
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RolService,
        { provide: getRepositoryToken(Rol), useValue: repo },
      ],
    }).compile();

    service = module.get<RolService>(RolService);
  });

  it('C01: crea y guarda un rol', async () => {
    repo.create.mockReturnValue(rol);
    repo.save.mockResolvedValue(rol);

    const resultado = await service.create(dto);

    expect(repo.create).toHaveBeenCalledWith(dto);
    expect(repo.save).toHaveBeenCalledWith(rol);
    expect(resultado).toEqual(rol);
  });

  it('C02: rechaza un nombre duplicado', async () => {
    repo.create.mockReturnValue(rol);
    repo.save.mockRejectedValue(errorPg('23505'));

    await expect(service.create(dto)).rejects.toThrow(
      new ConflictException('Ya existe un rol con ese nombre'),
    );
  });

  it('C03: lista los roles ordenados por nombre', async () => {
    repo.find.mockResolvedValue([rol]);

    const resultado = await service.findAll();

    expect(repo.find).toHaveBeenCalledWith({ order: { nombre: 'ASC' } });
    expect(resultado).toEqual([rol]);
  });

  it('C04: devuelve una lista vacía si no hay roles', async () => {
    repo.find.mockResolvedValue([]);

    expect(await service.findAll()).toEqual([]);
  });

  it('C05: obtiene un rol por su UUID', async () => {
    repo.findOneBy.mockResolvedValue(rol);

    const resultado = await service.findOne(rol.id_rol);

    expect(repo.findOneBy).toHaveBeenCalledWith({ id_rol: rol.id_rol });
    expect(resultado).toEqual(rol);
  });

  it('C06: rechaza un ID que no existe', async () => {
    repo.findOneBy.mockResolvedValue(null);

    await expect(service.findOne(rol.id_rol)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('C07: actualiza la descripción de un rol existente', async () => {
    const cambios: UpdateRolDto = { descripcion: 'Atiende el mostrador' };
    const actualizado = { ...rol, descripcion: 'Atiende el mostrador' };
    repo.findOneBy.mockResolvedValue(rol);
    repo.merge.mockReturnValue(actualizado);
    repo.save.mockResolvedValue(actualizado);

    const resultado = await service.update(rol.id_rol, cambios);

    expect(repo.merge).toHaveBeenCalledWith(rol, cambios);
    expect(repo.save).toHaveBeenCalledWith(actualizado);
    expect(resultado.descripcion).toBe('Atiende el mostrador');
  });

  it('C08: no actualiza si el UUID no existe', async () => {
    repo.findOneBy.mockResolvedValue(null);

    await expect(
      service.update(rol.id_rol, { nombre: 'OTRO' }),
    ).rejects.toThrow(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('C09: elimina un rol existente', async () => {
    repo.findOneBy.mockResolvedValue(rol);
    repo.remove.mockResolvedValue(rol);

    const resultado = await service.remove(rol.id_rol);

    expect(repo.remove).toHaveBeenCalledWith(rol);
    expect(resultado).toEqual({ mensaje: `Rol ${rol.id_rol} eliminado` });
  });

  it('C10: no elimina un rol asignado a usuarios', async () => {
    repo.findOneBy.mockResolvedValue(rol);
    repo.remove.mockRejectedValue(errorPg('23503'));

    await expect(service.remove(rol.id_rol)).rejects.toThrow(
      new ConflictException('El rol está asignado a uno o más usuarios'),
    );
  });

  it('C11: no convierte en 409 un error que no es de restricción', async () => {
    const caida = new Error('conexión perdida');
    repo.create.mockReturnValue(rol);
    repo.save.mockRejectedValue(caida);

    await expect(service.create(dto)).rejects.toBe(caida);
  });
});
