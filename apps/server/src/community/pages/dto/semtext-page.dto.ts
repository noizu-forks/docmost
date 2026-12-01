import { IsNotEmpty, IsString } from 'class-validator';

export class PutSemtextSourceDto {
  @IsString()
  @IsNotEmpty()
  source: string;
}
