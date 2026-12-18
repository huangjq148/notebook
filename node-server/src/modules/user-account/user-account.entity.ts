import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('t_user_account')
export class UserAccount {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 30 })
  username: string;

  @Column({ length: 255 })
  password: string;

  @Column({
    type: 'varchar',
    length: 40,
    nullable: true,
    transformer: {
      to: (value: number | null | undefined) =>
        value == null ? value : String(value),
      from: (value: string | null) => (value == null ? value : Number(value)),
    },
  })
  userId: number;

  @Column({ nullable: true })
  createUser: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  createTime: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  updateTime: string;
}
