import { jest, describe, beforeEach, it, expect } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FindManyOptions, QueryFailedError } from 'typeorm';
import { Persona } from './entities/persona.entity.js';
import { CreatePersonaDto } from './dto/create-persona.dto.js';
import { UpdatePersonaDto } from './dto/update-persona.dto.js';
import { PersonaService } from './persona.service.js';

// Repositorio simulado: solo los métodos que PersonaService usa de TypeORM
const crearRepoMock = () => ({
  create: jest.fn<(dto: CreatePersonaDto) => Persona>(),
  save: jest.fn<(persona: Persona) => Promise<Persona>>(),
  find: jest.fn<(opciones: FindManyOptions<Persona>) => Promise<Persona[]>>(),
  findOneBy: jest.fn<(where: Partial<Persona>) => Promise<Persona | null>>(),
  merge: jest.fn<(persona: Persona, dto: UpdatePersonaDto) => Persona>(),
  remove: jest.fn<(persona: Persona) => Promise<Persona>>(),
});

// Error tal como lo lanza TypeORM cuando PostgreSQL rechaza una restricción
const errorPg = (code: string) =>
  new QueryFailedError('SQL', [], Object.assign(new Error('pg'), { code }));

describe('PersonaService', () => {
  let service: PersonaService;
  let repo: ReturnType<typeof crearRepoMock>;

  // Objeto literal (no instancia de clase): se puede copiar con spread
  const persona = {
    id_persona: '550e8400-e29b-41d4-a716-446655440000',
    nombres: 'Ana',
    apellidos: 'Perez',
    identificacion: 'PRUEBA-001',
    correo: 'ana.prueba@example.com',
    telefono: '0991234567',
    estado: true,
  } satisfies Persona;

  const dto: CreatePersonaDto = {
    nombres: 'Ana',
    apellidos: 'Perez',
    identificacion: 'PRUEBA-001',
    correo: 'ana.prueba@example.com',
    telefono: '0991234567',
  };

  beforeEach(async () => {
    repo = crearRepoMock(); // mocks nuevos en cada caso: sin contaminación entre pruebas
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PersonaService,
        { provide: getRepositoryToken(Persona), useValue: repo },
      ],
    }).compile();

    service = module.get<PersonaService>(PersonaService);
  });

  it('C01: crea y guarda una persona', async () => {
    // ARRANGE
    repo.create.mockReturnValue(persona);
    repo.save.mockResolvedValue(persona);

    // ACT
    const resultado = await service.create(dto);

    // ASSERT
    expect(repo.create).toHaveBeenCalledWith(dto);
    expect(repo.save).toHaveBeenCalledWith(persona);
    expect(resultado).toEqual(persona);
  });

  it('C02: rechaza una identificación duplicada', async () => {
    // ARRANGE
    repo.create.mockReturnValue(persona);
    repo.save.mockRejectedValue(errorPg('23505'));

    // ACT
    const accion = service.create(dto);

    // ASSERT
    await expect(accion).rejects.toThrow(ConflictException);
    await expect(accion).rejects.toThrow(
      'Ya existe una persona con esa identificación',
    );
  });

  it('C03: lista las personas ordenadas por apellidos y nombres', async () => {
    // ARRANGE
    const otra = {
      ...persona,
      id_persona: '6fa459ea-ee8a-4ca4-894e-db77e160355e',
      nombres: 'Luis',
      apellidos: 'Zambrano',
      identificacion: 'PRUEBA-002',
    };
    repo.find.mockResolvedValue([persona, otra]);

    // ACT
    const resultado = await service.findAll();

    // ASSERT
    expect(repo.find).toHaveBeenCalledWith({
      order: { apellidos: 'ASC', nombres: 'ASC' },
    });
    expect(resultado).toEqual([persona, otra]);
  });

  it('C04: devuelve una lista vacía si no hay personas', async () => {
    // ARRANGE
    repo.find.mockResolvedValue([]);

    // ACT
    const resultado = await service.findAll();

    // ASSERT
    expect(resultado).toEqual([]);
  });

  it('C05: obtiene una persona por su UUID', async () => {
    // ARRANGE
    repo.findOneBy.mockResolvedValue(persona);

    // ACT
    const resultado = await service.findOne(persona.id_persona);

    // ASSERT
    expect(repo.findOneBy).toHaveBeenCalledWith({
      id_persona: persona.id_persona,
    });
    expect(resultado).toEqual(persona);
  });

  it('C06: rechaza un ID que no existe', async () => {
    // ARRANGE
    repo.findOneBy.mockResolvedValue(null);

    // ACT
    const accion = service.findOne(persona.id_persona);

    // ASSERT
    await expect(accion).rejects.toThrow(NotFoundException);
    expect(repo.findOneBy).toHaveBeenCalledWith({
      id_persona: persona.id_persona,
    });
  });

  it('C07: actualiza el teléfono de una persona existente', async () => {
    // ARRANGE
    const cambios: UpdatePersonaDto = { telefono: '0987654321' };
    const actualizada = { ...persona, telefono: '0987654321' };
    repo.findOneBy.mockResolvedValue(persona);
    repo.merge.mockReturnValue(actualizada);
    repo.save.mockResolvedValue(actualizada);

    // ACT
    const resultado = await service.update(persona.id_persona, cambios);

    // ASSERT
    expect(repo.merge).toHaveBeenCalledWith(persona, cambios);
    expect(repo.save).toHaveBeenCalledWith(actualizada);
    expect(resultado.telefono).toBe('0987654321');
  });

  it('C08: no actualiza si el UUID no existe', async () => {
    // ARRANGE
    repo.findOneBy.mockResolvedValue(null);

    // ACT
    const accion = service.update(persona.id_persona, {
      telefono: '0987654321',
    });

    // ASSERT
    await expect(accion).rejects.toThrow(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('C09: elimina una persona existente', async () => {
    // ARRANGE
    repo.findOneBy.mockResolvedValue(persona);
    repo.remove.mockResolvedValue(persona);

    // ACT
    const resultado = await service.remove(persona.id_persona);

    // ASSERT
    expect(repo.remove).toHaveBeenCalledWith(persona);
    expect(resultado).toEqual({
      mensaje: `Persona ${persona.id_persona} eliminada`,
    });
  });

  it('C10: no elimina una persona con usuario asociado', async () => {
    // ARRANGE
    repo.findOneBy.mockResolvedValue(persona);
    repo.remove.mockRejectedValue(errorPg('23503'));

    // ACT
    const accion = service.remove(persona.id_persona);

    // ASSERT
    await expect(accion).rejects.toThrow(ConflictException);
    await expect(accion).rejects.toThrow(
      'La persona tiene una cuenta de usuario asociada',
    );
  });
});
