import {
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  it,
  expect,
} from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource, Repository } from 'typeorm';
import { CreatePersonaDto } from './dto/create-persona.dto.js';
import { Persona } from './entities/persona.entity.js';
import { PersonaService } from './persona.service.js';

// Integración real: PersonaService + TypeORM + PostgreSQL de pruebas (puerto 5435)
describe('PersonaService - Integracion', () => {
  let modulo: TestingModule;
  let service: PersonaService;
  let repo: Repository<Persona>;
  let db: DataSource;

  // Datos de prueba: función para obtener una copia nueva en cada caso
  const ejemplo = (): CreatePersonaDto => ({
    nombres: 'Ana',
    apellidos: 'Perez',
    identificacion: '1712345678',
    correo: 'ana@example.com',
    telefono: '0991234567',
    estado: true,
  });

  beforeAll(async () => {
    const password = process.env.DB_TEST_PASSWORD;
    if (!password) throw new Error('Falta DB_TEST_PASSWORD');

    modulo = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: '127.0.0.1',
          port: 5435,
          username: 'biblioteca_test',
          password,
          database: 'biblioteca_test_db',
          entities: [Persona],
          synchronize: false,
          retryAttempts: 1, // si PostgreSQL no está, falla rápido en vez de reintentar 9 veces
        }),
        TypeOrmModule.forFeature([Persona]),
      ],
      providers: [PersonaService],
    }).compile();

    service = modulo.get(PersonaService);
    repo = modulo.get<Repository<Persona>>(getRepositoryToken(Persona));
    db = modulo.get(DataSource);

    // Mismo esquema que producción (4 tablas y sus FK), recreado en cada ejecución.
    // El dump vacía search_path para su sesión; se restaura al final.
    const esquema = readFileSync(
      join(import.meta.dirname, '../../../database/01_schema.sql'),
      'utf8',
    );
    await db.query(
      `DROP SCHEMA public CASCADE; CREATE SCHEMA public;
       ${esquema}
       SET search_path TO public;`,
    );
  }, 30000);

  // Tablas vacías antes de cada caso. CASCADE porque usuario referencia a persona
  // (repo.clear() falla con la FK real).
  beforeEach(async () => {
    await db.query('TRUNCATE persona, usuario, usuario_rol CASCADE');
  });

  afterAll(async () => {
    await modulo?.close();
  });

  // I01: escenario positivo
  it('I01: guarda persona en PostgreSQL', async () => {
    const dto = ejemplo();
    const resultado = await service.create(dto);
    const guardado = await repo.findOneBy({
      id_persona: resultado.id_persona,
    });

    expect(resultado.id_persona).toBeDefined();
    expect(guardado).toMatchObject(dto);
    expect(await repo.count()).toBe(1);
  });

  // I02: escenario negativo. El servicio traduce el 23505 de PostgreSQL a 409
  it('I02: error por identificacion duplicada', async () => {
    const dto = ejemplo();
    await service.create(dto);

    await expect(
      service.create({ ...dto, nombres: 'Maria', correo: 'maria@example.com' }),
    ).rejects.toThrow(
      new ConflictException('Ya existe una persona con esa identificación'),
    );
    expect(await repo.count()).toBe(1);
  });

  // I03: actualiza y elimina contra la base real
  it('I03: actualiza y elimina una persona', async () => {
    const { id_persona } = await service.create(ejemplo());

    const actualizada = await service.update(id_persona, {
      telefono: '0990000000',
    });
    expect(actualizada.telefono).toBe('0990000000');

    await service.remove(id_persona);
    await expect(service.findOne(id_persona)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await repo.count()).toBe(0);
  });

  // I04: la FK usuario -> persona impide borrar (23503 traducido a 409)
  it('I04: no elimina una persona con cuenta de usuario', async () => {
    const { id_persona } = await service.create(ejemplo());
    await db.query(
      `INSERT INTO usuario (id_persona, username, password_hash) VALUES ($1, 'ana', 'hash')`,
      [id_persona],
    );

    await expect(service.remove(id_persona)).rejects.toThrow(
      new ConflictException('La persona tiene una cuenta de usuario asociada'),
    );
    expect(await repo.count()).toBe(1);
  });
});
