import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type GraphQueryInput,
  graphQuerySchema,
  type SearchQueryInput,
  searchQuerySchema,
} from "@reposneaker/contracts";
import { type AuthenticatedUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { CodeIntelligenceService } from "./code-intelligence.service";

@ApiTags("code-intelligence")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("repositories/:id")
export class CodeIntelligenceController {
  constructor(private readonly codeIntelService: CodeIntelligenceService) {}

  @Get("files")
  @ApiOperation({ summary: "List indexed files for a repository snapshot" })
  listFiles(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("snapshotId") snapshotId?: string,
  ) {
    return this.codeIntelService.listFiles(user.id, id, snapshotId);
  }

  @Get("file")
  @ApiOperation({ summary: "Fetch source content and symbols for a single file" })
  getFile(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("path") path: string,
    @Query("snapshotId") snapshotId?: string,
  ) {
    return this.codeIntelService.getFile(user.id, id, path, snapshotId);
  }

  @Get("symbols")
  @ApiOperation({ summary: "Search or list extracted symbols in a snapshot" })
  listSymbols(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("q") q?: string,
    @Query("kind") kind?: string,
    @Query("file") file?: string,
    @Query("snapshotId") snapshotId?: string,
  ) {
    return this.codeIntelService.listSymbols(user.id, id, { q, kind, file, snapshotId });
  }

  @Get("graph")
  @ApiOperation({ summary: "Query dependency and call graph nodes/edges with filters and depth" })
  getGraph(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(graphQuerySchema)) query: GraphQueryInput,
  ) {
    return this.codeIntelService.getGraph(user.id, id, query);
  }

  @Get("nodes/:nodeId")
  @ApiOperation({ summary: "Get callers, callees, and source preview for a graph node" })
  getNode(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("nodeId") nodeId: string,
    @Query("snapshotId") snapshotId?: string,
  ) {
    return this.codeIntelService.getNodeDetails(user.id, id, decodeURIComponent(nodeId), snapshotId);
  }

  @Get("search")
  @ApiOperation({ summary: "Run hybrid semantic, lexical, symbol, and graph retrieval" })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQueryInput,
  ) {
    return this.codeIntelService.search(user.id, id, query);
  }
}
