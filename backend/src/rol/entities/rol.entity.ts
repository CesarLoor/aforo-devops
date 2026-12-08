import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

// Tabla rol: se asigna a los usuarios mediante usuario_rol
@Entity('rol')
export class Rol {
  @PrimaryGeneratedColumn('uuid')
  id_rol: string;

  @Column({ length: 50, unique: true })
  nombre: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  descripcion: string | null;

  @Column({ default: true })
  estado: boolean;
}
